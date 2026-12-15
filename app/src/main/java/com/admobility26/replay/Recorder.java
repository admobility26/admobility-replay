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
 private final ThreadPoolExecutor writer=new ThreadPoolExecutor(1,1,0L,TimeUnit.MILLISECONDS,new ArrayBlockingQueue<Runnable>(3));
 private MediaCodec codec;
 private MediaFormat format;
 private volatile boolean running;
 private volatile long lastFrameAt;
 private volatile String failure;
 boolean healthy(){return running&&failure==null&&lastFrameAt>0&&SystemClock.elapsedRealtime()-lastFrameAt<2500;}
 String failure(){return failure;}
 synchronized void resetBuffer(){ring.clear();}

 private Thread drain;
 Surface surface;
 int orientationHint=0;
 interface Result {void done(String error);}
 interface Sidecar {void write(File destination,long durationUs) throws IOException;}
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
   try{while(running){
    int n=codec.dequeueOutputBuffer(b,10000);
    if(n==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){synchronized(this){format=codec.getOutputFormat();}}
    else if(n>=0){
     if(b.size>0&&(b.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
      ByteBuffer q=codec.getOutputBuffer(n);q.position(b.offset);q.limit(b.offset+b.size);
      byte[] bytes=new byte[b.size];q.get(bytes);
      lastFrameAt=SystemClock.elapsedRealtime();synchronized(this){if(!ring.isEmpty()&&b.presentationTimeUs-ring.peekLast().time()>1500000L)ring.clear();ring.addLast(new Frame(bytes,b.presentationTimeUs,b.flags));while(!ring.isEmpty()&&ring.peekFirst().time()<b.presentationTimeUs-62000000L)ring.removeFirst();}
     }codec.releaseOutputBuffer(n,false);
    }
   }
  }catch(Exception e){failure=e.getClass().getSimpleName();running=false;}
  });drain.start();
 }
 synchronized boolean ready(){return healthy()&&format!=null&&!ring.isEmpty()&&ring.peekLast().time()-ring.peekFirst().time()>=26000000L;}
 synchronized void save(File dest,long requestedDuration,Sidecar sidecar,Result result){
  if(!healthy()||format==null||ring.isEmpty()){result.done("Búfer no preparado");return;}
  List<Frame> frames=new ArrayList<>(ring); MediaFormat fmt=format;
  long cutoff=frames.get(frames.size()-1).time()-requestedDuration;
  int start=-1;
  for(int i=0;i<frames.size();i++){Frame f=frames.get(i);if((f.flags()&MediaCodec.BUFFER_FLAG_KEY_FRAME)!=0){if(start<0||f.time()<=cutoff)start=i;}}
  if(start<0||frames.get(frames.size()-1).time()-frames.get(start).time()<requestedDuration-1500000L){result.done("Búfer de vídeo incompleto");return;}
  if(dest.getParentFile().getUsableSpace()<80L*1024*1024){result.done("Espacio insuficiente para guardar la incidencia");return;}
  List<Frame> selected=new ArrayList<>(frames.subList(start,frames.size()));
  try{writer.execute(()->{
   File tmp=new File(dest.getPath()+".tmp");File csv=new File(dest.getPath()+".csv");File csvTmp=new File(csv.getPath()+".tmp");MediaMuxer m=null;
   try{m=new MediaMuxer(tmp.getPath(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);m.setOrientationHint(orientationHint);int track=m.addTrack(fmt);m.start();
    long t=selected.get(0).time();for(Frame f:selected){MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();info.set(0,f.data().length,f.time()-t,f.flags());m.writeSampleData(track,ByteBuffer.wrap(f.data()),info);}
    m.stop();m.release();m=null;try(RandomAccessFile file=new RandomAccessFile(tmp,"rw")){file.getFD().sync();}sidecar.write(csvTmp,selected.get(selected.size()-1).time()-selected.get(0).time());if(!csvTmp.renameTo(csv))throw new IOException("No se pudo guardar GPS");if(!tmp.renameTo(dest))throw new IOException("No se pudo guardar");result.done(null);
   }catch(Exception e){if(m!=null)try{m.release();}catch(Exception ignored){}tmp.delete();csvTmp.delete();if(!dest.exists())csv.delete();result.done(e.toString());}
  });}catch(RejectedExecutionException e){result.done("Guardado ocupado; vuelve a pulsar");}
 }
 void stop(){running=false;if(drain!=null)try{drain.join(500);}catch(InterruptedException ignored){}if(codec!=null){try{codec.stop();}catch(Exception ignored){}codec.release();codec=null;}if(surface!=null)surface.release();synchronized(this){ring.clear();format=null;}writer.shutdown();}
}
