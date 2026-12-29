using System;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace Ccbcm {
 public partial class Player {
  // Wait for all file handles from a cancelled selection to close before A -> B -> A.
  static readonly SemaphoreSlim downloadGate=new SemaphoreSlim(1,1);
  sealed class Transfer {
   public long Total,Done,Resumed;
   public volatile string Stage="正在连接";
   public volatile string Title;
   public long Bytes {get{return Interlocked.Read(ref Done);}}
  }
  public static string CacheRemote(string id){return CacheRemote(id,CancellationToken.None,new Transfer());}
  static string CacheRemote(string id,CancellationToken token,Transfer progress){
   if(!Regex.IsMatch(id,@"\A(?:[a-f0-9]{64}|cat|lines|caffeine|tux)\z"))throw new Exception("壁纸链接无效。");
   downloadGate.Wait(token);
   try{
    ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
    ServicePointManager.DefaultConnectionLimit=Math.Max(2,ServicePointManager.DefaultConnectionLimit);
    bool bundled=id.Length!=64;
    string root="https://ccbcm.net/api/published-videos/"+id,cache=Path.Combine(Dir,"Cache");
    Directory.CreateDirectory(cache);
    string existing=null;
    foreach(string ext in new[]{".mp4",".jpg",".png",".mov",".webm",".mkv"}){
     var f=new FileInfo(Path.Combine(cache,id+ext));
     if(f.Exists&&f.Length>=32&&f.Length<=200*1024*1024){existing=f.FullName;break;}
    }
    // Hash the cached file in parallel with the mandatory live publication check.
    var check=existing==null?null:Task.Run(()=>{try{return DigestFile(existing);}catch(IOException){return null;}});
    var meta=Manifest(root+"/manifest",token);
    if(meta.size<32||meta.size>200*1024*1024||!Regex.IsMatch(meta.sha256??"",@"\A[a-f0-9]{64}\z"))throw new InvalidDataException("壁纸信息无效。");
    meta.mime=meta.mime??(bundled?"image/png":"video/mp4");
    string file=Path.Combine(cache,id+Extension(meta.mime));
    progress.Title=meta.title;
    token.ThrowIfCancellationRequested();
    if(existing==file&&check.Result==meta.sha256&&new FileInfo(file).Length==meta.size)return file;
    string url=bundled?"https://ccbcm.net/gallery/media/"+id+".png":root+"/content";
    return DownloadOriginal(url,cache,file,id,meta,bundled,token,progress);
   }finally{downloadGate.Release();}
  }
  static int Lanes(long size){return size>=6*1024*1024?2:1;}
  static string DownloadOriginal(string url,string cache,string file,string id,RemoteWallpaper meta,bool bundled,CancellationToken token,Transfer progress){
   int workers=bundled?1:Lanes(meta.size);
   // Resume at the byte boundary, so ranges can be large. On a high-latency
   // connection this avoids paying a round trip for every few MB.
   long span=workers==1?meta.size:Math.Min(48*1024*1024,(meta.size+workers-1)/workers);
   int count=(int)((meta.size+span-1)/span);
   string dir=Path.Combine(cache,"Partial");
   Directory.CreateDirectory(dir);
   // Only expire our own abandoned segment files, never completed media.
   foreach(var old in new DirectoryInfo(dir).EnumerateFiles("*.part")){
    if(Regex.IsMatch(old.Name,@"\A[a-f0-9]{64}\.[0-9]{1,3}\.[0-9]{1,3}\.part\z")&&old.LastWriteTimeUtc<DateTime.UtcNow.AddDays(-7))
     try{old.Delete();}catch(IOException){}catch(UnauthorizedAccessException){}
   }
   string[] parts=new string[count];
   long resumed=0;
   for(int i=0;i<count;i++){
    parts[i]=Path.Combine(dir,meta.sha256+"."+count+"."+i+".part");
    var f=new FileInfo(parts[i]);
    if(!f.Exists)continue;
    if(bundled||f.Length>Math.Min(span,meta.size-i*span)){f.Delete();continue;}
    resumed+=f.Length;
   }
   Interlocked.Exchange(ref progress.Resumed,resumed);
   Interlocked.Exchange(ref progress.Done,resumed);
   Interlocked.Exchange(ref progress.Total,meta.size);
   progress.Stage=resumed==0?"正在下载":"正在续传";
   Log("transfer_start id="+id+" bytes="+meta.size+" lanes="+workers+" segments="+count+" saved="+resumed);
   using(var all=CancellationTokenSource.CreateLinkedTokenSource(token)){
    int next=-1;
    var jobs=new Task[workers];
    for(int i=0;i<workers;i++){
     jobs[i]=Task.Run(()=>{
      try{
       int index;
       while((index=Interlocked.Increment(ref next))<count)
        ReadSegment(url,meta,bundled,parts[index],index*span,Math.Min(meta.size,(index+1)*span)-1,all.Token,progress);
      }
      catch{all.Cancel();throw;}
     });
    }
    try{Task.WaitAll(jobs);}
    catch(AggregateException ex){
     token.ThrowIfCancellationRequested();
     var errors=ex.Flatten().InnerExceptions;
     foreach(var error in errors)if(!(error is OperationCanceledException))throw error;
     throw errors[0];
    }
   }
   token.ThrowIfCancellationRequested();
   progress.Stage="正在校验原文件";
   string temp=file+".assembling";
   try{
    using(var output=new FileStream(temp,FileMode.Create,FileAccess.Write,FileShare.None,131072,FileOptions.SequentialScan))
    using(var sha=new SHA256Cng()){
     byte[] buffer=new byte[131072];
     foreach(string part in parts){
      using(var input=File.OpenRead(part)){
       int n;
       while((n=input.Read(buffer,0,buffer.Length))>0){
        token.ThrowIfCancellationRequested();
        sha.TransformBlock(buffer,0,n,null,0);output.Write(buffer,0,n);
       }
      }
     }
     sha.TransformFinalBlock(buffer,0,0);
     if(output.Length!=meta.size||Hex(sha.Hash)!=meta.sha256){
      foreach(string part in parts)File.Delete(part);
      throw new InvalidDataException("文件校验失败，已清除损坏的分块，请重试。");
     }
    }
    token.ThrowIfCancellationRequested();
    if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);
    foreach(string part in parts)try{File.Delete(part);}catch(IOException){}catch(UnauthorizedAccessException){}
    return file;
   }finally{if(File.Exists(temp))File.Delete(temp);}
  }
  static void ReadSegment(string url,RemoteWallpaper meta,bool bundled,string part,long start,long end,CancellationToken token,Transfer progress){
   byte[] block=new byte[65536];
   for(int attempt=0;;attempt++){
    token.ThrowIfCancellationRequested();
    long offset=File.Exists(part)?new FileInfo(part).Length:0;
    if(offset==end-start+1)return;
    if(bundled&&offset>0){File.Delete(part);Interlocked.Add(ref progress.Done,-offset);offset=0;}
    var request=Request(url);
    request.Timeout=45000;request.ReadWriteTimeout=45000;
    request.ServicePoint.ConnectionLimit=Math.Max(2,request.ServicePoint.ConnectionLimit);
    if(!bundled)request.AddRange(start+offset,end);
    try{
     using(token.Register(request.Abort))
     using(var response=GetResponse(request)){
      if(bundled?response.StatusCode!=HttpStatusCode.OK:
         response.StatusCode!=HttpStatusCode.PartialContent||
         response.Headers["Content-Range"]!="bytes "+(start+offset)+"-"+end+"/"+meta.size||
         response.Headers["X-CCBCM-SHA256"]!=meta.sha256)
       throw new InvalidDataException("壁纸已更新或分块范围不匹配，请重新选择。");
      if(response.ContentType.Split(';')[0].Trim()!=meta.mime)throw new InvalidDataException("壁纸格式不匹配。");
      using(var stream=response.GetResponseStream())
      using(var output=new FileStream(part,FileMode.Append,FileAccess.Write,FileShare.Read,65536)){
       int n;
       while((n=stream.Read(block,0,block.Length))>0){
        token.ThrowIfCancellationRequested();
        if(output.Position+n>end-start+1)throw new InvalidDataException("分块大小不符。");
        output.Write(block,0,n);Interlocked.Add(ref progress.Done,n);
       }
       if(output.Position!=end-start+1)throw new EndOfStreamException("下载中断。");
       return;
      }
     }
    }catch(Exception e){
     token.ThrowIfCancellationRequested();
     var web=e as WebException;
     var http=web==null?null:web.Response as HttpWebResponse;
     if(attempt>=2||(!(e is IOException)&&web==null)||(http!=null&&(int)http.StatusCode<500))throw;
     Log("transfer_retry offset="+(start+offset)+" reason="+e.GetType().Name);
     if(token.WaitHandle.WaitOne(300*(attempt+1)))token.ThrowIfCancellationRequested();
    }
   }
  }
 }
}
