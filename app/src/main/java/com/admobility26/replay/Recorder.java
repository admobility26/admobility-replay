package com.admobility26.replay;
import android.media.*;
import android.view.Surface;
import java.io.*;
import java.nio.*;
import java.util.*;
import java.util.concurrent.*;
import android.os.SystemClock;

final class Recorder {
 record Frame(byte[] data,long time,int flags){}
 private final ArrayDeque<Frame> ring=new ArrayDeque<>();
 private final ExecutorService writer=Executors.newSingleThreadExecutor();
 private MediaCodec codec;
 private MediaFormat format;
 private volatile boolean running;
 private Thread drain;
 Surface surface;
 interface Result {void done(String error);}
 void start() throws Exception {
  MediaFormat f=MediaFormat.createVideoFormat("video/avc",1280,720);
  f.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
  f.setInteger(MediaFormat.KEY_BIT_RATE,4000000);
  f.setInteger(MediaFormat.KEY_FRAME_RATE,30);
  f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1);
  codec=MediaCodec.createEncoderByType("video/avc");
  codec.configure(f,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);
  surface=codec.createInputSurface();codec.start();running=true;
  drain=new Thread(()->{
   MediaCodec.BufferInfo b=new MediaCodec.BufferInfo();
   while(running){
    int n=codec.dequeueOutputBuffer(b,10000);
    if(n==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){synchronized(this){format=codec.getOutputFormat();}}
    else if(n>=0){
     if(b.size>0&&(b.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
      ByteBuffer q=codec.getOutputBuffer(n);q.position(b.offset);q.limit(b.offset+b.size);
      byte[] bytes=new byte[b.size];q.get(bytes);
      synchronized(this){ring.addLast(new Frame(bytes,b.presentationTimeUs,b.flags));while(!ring.isEmpty()&&ring.peekFirst().time()<b.presentationTimeUs-62000000L)ring.removeFirst();}
     }codec.releaseOutputBuffer(n,false);
    }
   }
  });drain.start();
 }
 synchronized void save(File dest,Result result){
  if(format==null||ring.isEmpty()){result.done("Búfer no preparado");return;}
  List<Frame> frames=new ArrayList<>(ring); MediaFormat fmt=format;
  long cutoff=frames.get(frames.size()-1).time()-50000000L;
  int start=-1;
  for(int i=0;i<frames.size();i++){Frame f=frames.get(i);if((f.flags()&MediaCodec.BUFFER_FLAG_KEY_FRAME)!=0){if(start<0||f.time()<=cutoff)start=i;}}
  if(start<0){result.done("Sin fotograma inicial");return;}
  List<Frame> selected=new ArrayList<>(frames.subList(start,frames.size()));
  writer.execute(()->{
   File tmp=new File(dest.getPath()+".tmp");MediaMuxer m=null;
   try{m=new MediaMuxer(tmp.getPath(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);int track=m.addTrack(fmt);m.start();
    long t=selected.get(0).time();for(Frame f:selected){MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();info.set(0,f.data().length,f.time()-t,f.flags());m.writeSampleData(track,ByteBuffer.wrap(f.data()),info);}
    m.stop();m.release();m=null;if(!tmp.renameTo(dest))throw new IOException("No se pudo guardar");result.done(null);
   }catch(Exception e){if(m!=null)try{m.release();}catch(Exception ignored){}tmp.delete();result.done(e.toString());}
  });
 }
 void stop(){running=false;if(drain!=null)try{drain.join(500);}catch(InterruptedException ignored){}if(codec!=null){try{codec.stop();}catch(Exception ignored){}codec.release();codec=null;}if(surface!=null)surface.release();synchronized(this){ring.clear();format=null;}}
}
