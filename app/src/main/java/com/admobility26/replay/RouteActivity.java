package com.admobility26.replay;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.hardware.camera2.*;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.location.*;
import android.media.*;
import android.net.Uri;
import android.os.*;
import android.util.Size;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;

public class RouteActivity extends Activity {
 final Handler ui=new Handler(Looper.getMainLooper());
 Spinner lenses,qualities; Button start,stop,export; TextView status; TextureView view;
 CameraDevice camera; CameraCaptureSession session; MediaRecorder recorder; Surface preview,output;
 LocationManager lm; BufferedWriter gpx; File dir,video,track; boolean busy,recording,valid,exporting; int generation;
 long baseWall,baseElapsed; final ArrayList<String> ids=new ArrayList<>(); final ArrayList<Size> sizes=new ArrayList<>();
 final LocationListener listener=new LocationListener(){public void onLocationChanged(Location l){
  if(!recording||gpx==null)return;
  try{long ms=baseWall+(l.getElapsedRealtimeNanos()-baseElapsed)/1000000L;if(ms<baseWall)return;
   gpx.write(String.format(Locale.US,"<trkpt lat=\"%.8f\" lon=\"%.8f\"><ele>%.2f</ele><time>%s</time></trkpt>\n",l.getLatitude(),l.getLongitude(),l.getAltitude(),iso(ms)));gpx.flush();
  }catch(IOException e){finishRoute("Error escribiendo GPS");}
 }};
 static String iso(long t){SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",Locale.US);f.setTimeZone(TimeZone.getTimeZone("UTC"));return f.format(new Date(t));}
 @Override public void onCreate(Bundle b){super.onCreate(b);getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
 LinearLayout root=new LinearLayout(this);root.setOrientation(1);setContentView(root);
 status=new TextView(this);status.setText("Recorridos DEV · GPS interno · sin audio");root.addView(status);
 LinearLayout controls=new LinearLayout(this);root.addView(controls);lenses=new Spinner(this);qualities=new Spinner(this);controls.addView(lenses,new LinearLayout.LayoutParams(0,-2,1));controls.addView(qualities,new LinearLayout.LayoutParams(0,-2,1));
 start=new Button(this);start.setText("Grabar");controls.addView(start);stop=new Button(this);stop.setText("Finalizar");controls.addView(stop);export=new Button(this);export.setText("Exportar MP4 + GPX");controls.addView(export);
 view=new TextureView(this);root.addView(view,new LinearLayout.LayoutParams(-1,0,1));
 start.setOnClickListener(v->begin());stop.setOnClickListener(v->finishRoute("Recorrido finalizado"));export.setOnClickListener(v->chooseExport());
 lenses.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){public void onItemSelected(AdapterView<?> p,View v,int pos,long id){loadSizes();}public void onNothingSelected(AdapterView<?> p){}});
 loadLenses();buttons(); }
 void buttons(){start.setEnabled(!busy&&!recording&&!exporting&&!ids.isEmpty()&&!sizes.isEmpty());stop.setEnabled(busy||recording);export.setEnabled(!busy&&!recording&&!exporting);lenses.setEnabled(!busy&&!recording&&!exporting);qualities.setEnabled(!busy&&!recording&&!exporting);}
 void loadLenses(){ArrayList<String> labels=new ArrayList<>();try{CameraManager cm=getSystemService(CameraManager.class);for(String id:cm.getCameraIdList()){CameraCharacteristics c=cm.getCameraCharacteristics(id);if(!Objects.equals(c.get(CameraCharacteristics.LENS_FACING),CameraCharacteristics.LENS_FACING_BACK))continue;ids.add(id);float[] f=c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);labels.add("Trasera "+id+(f!=null&&f.length>0?String.format(Locale.US," · %.1f mm",f[0]):""));}}catch(Exception e){status.setText(e.toString());}lenses.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,labels));loadSizes();}
 void loadSizes(){sizes.clear();ArrayList<String> labels=new ArrayList<>();try{if(lenses.getSelectedItemPosition()>=0){CameraCharacteristics c=getSystemService(CameraManager.class).getCameraCharacteristics(ids.get(lenses.getSelectedItemPosition()));StreamConfigurationMap m=c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);Size[] supported=m.getOutputSizes(MediaRecorder.class);for(Size desired:new Size[]{new Size(1920,1080),new Size(3840,2160),new Size(1280,720)})if(Arrays.asList(supported).contains(desired)){sizes.add(desired);labels.add(desired.getWidth()+" × "+desired.getHeight()+" · 30 fps");}}}catch(Exception e){status.setText(e.toString());}qualities.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,labels));buttons();}
 void begin(){if(busy||recording||exporting)return;if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED||checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.CAMERA,Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION},10);status.setText("Autoriza cámara y ubicación precisa y vuelve a pulsar Grabar");return;}if(!view.isAvailable()){status.setText("Vista de cámara aún no disponible");return;}
 if(lenses.getSelectedItemPosition()<0||qualities.getSelectedItemPosition()<0)return;
 busy=true;valid=false;buttons();final int token=++generation;
 try{Size size=sizes.get(qualities.getSelectedItemPosition());String id=ids.get(lenses.getSelectedItemPosition());
 File parent=new File(getFilesDir(),"recorridos");dir=new File(parent,new SimpleDateFormat("yyyy-MM-dd_HH-mm-ss-SSS",Locale.US).format(new Date()));if(!dir.mkdirs())throw new IOException("No se pudo crear carpeta");
 video=new File(dir,"video_original.mp4");track=new File(dir,"recorrido.gpx");
 recorder=new MediaRecorder();recorder.setVideoSource(MediaRecorder.VideoSource.SURFACE);recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);recorder.setVideoEncoder(MediaRecorder.VideoEncoder.H264);recorder.setVideoSize(size.getWidth(),size.getHeight());recorder.setVideoFrameRate(30);recorder.setVideoEncodingBitRate(size.getWidth()>=3840?40000000:size.getWidth()>=1920?12000000:6000000);recorder.setOutputFile(video.getAbsolutePath());recorder.setOnErrorListener((r,w,e)->ui.post(()->{if(token==generation)finishRoute("Error de grabación");}));recorder.prepare();output=recorder.getSurface();
 view.getSurfaceTexture().setDefaultBufferSize(1280,720);preview=new Surface(view.getSurfaceTexture());
 getSystemService(CameraManager.class).openCamera(id,new CameraDevice.StateCallback(){public void onOpened(CameraDevice c){if(token!=generation){c.close();return;}camera=c;try{c.createCaptureSession(Arrays.asList(preview,output),new CameraCaptureSession.StateCallback(){public void onConfigured(CameraCaptureSession s){if(token!=generation){s.close();return;}session=s;try{CaptureRequest.Builder r=c.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);r.addTarget(preview);r.addTarget(output);s.setRepeatingRequest(r.build(),null,ui);gpx=new BufferedWriter(new OutputStreamWriter(new FileOutputStream(track),java.nio.charset.StandardCharsets.UTF_8));baseWall=System.currentTimeMillis();baseElapsed=SystemClock.elapsedRealtimeNanos();gpx.write("<?xml version=\"1.0\" encoding=\"UTF-8\"?><gpx version=\"1.1\" creator=\"AD Replay DEV\" xmlns=\"http://www.topografix.com/GPX/1/1\"><metadata><time>"+iso(baseWall)+"</time></metadata><trk><name>Recorrido</name><trkseg>\n");gpx.flush();recorder.start();recording=true;busy=false;lm=getSystemService(LocationManager.class);lm.requestLocationUpdates(LocationManager.GPS_PROVIDER,500,0,listener);status.setText("● REC · "+size+" · GPS interno");buttons();}catch(Exception e){finishRoute(e.toString());}}public void onConfigureFailed(CameraCaptureSession s){s.close();if(token==generation)finishRoute("Resolución o combinación de cámara no compatible");}},ui);}catch(Exception e){finishRoute(e.toString());}}public void onDisconnected(CameraDevice c){c.close();if(token==generation)finishRoute("Cámara desconectada");}public void onError(CameraDevice c,int e){c.close();if(token==generation)finishRoute("Error de cámara "+e);}},ui);
 }catch(Exception e){finishRoute(e.toString());}}
 void finishRoute(String message){if(!busy&&!recording)return;generation++;boolean was=recording;recording=false;busy=false;if(lm!=null){try{lm.removeUpdates(listener);}catch(Exception ignored){}lm=null;}
 if(session!=null){try{session.stopRepeating();}catch(Exception ignored){}session.close();session=null;}if(camera!=null){camera.close();camera=null;}
 boolean saved=false;if(recorder!=null){if(was)try{recorder.stop();saved=true;}catch(Exception ignored){}try{recorder.release();}catch(Exception ignored){}recorder=null;}
 if(preview!=null){preview.release();preview=null;}output=null;
 if(gpx!=null){try{gpx.write("</trkseg></trk></gpx>");gpx.close();}catch(IOException e){saved=false;}gpx=null;}
 valid=saved&&video!=null&&video.length()>0&&track!=null&&track.length()>0;
 if(valid){try{new File(dir,".complete").createNewFile();}catch(IOException e){valid=false;}}
 status.setText(message+(valid?" · guardado: "+dir.getName():" · no se ha validado el archivo"));buttons();}
 File selected;
 void chooseExport(){File[] folders=new File(getFilesDir(),"recorridos").listFiles(f->f.isDirectory()&&new File(f,".complete").isFile());if(folders==null||folders.length==0){status.setText("No hay recorridos finalizados");return;}Arrays.sort(folders,Comparator.comparing(File::getName).reversed());String[] names=new String[folders.length];for(int i=0;i<folders.length;i++)names[i]=folders[i].getName();new AlertDialog.Builder(this).setTitle("Selecciona recorrido").setItems(names,(d,i)->{selected=folders[i];Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);intent.setType("application/zip");intent.addCategory(Intent.CATEGORY_OPENABLE);intent.putExtra(Intent.EXTRA_TITLE,"ADReplay_"+selected.getName()+".zip");startActivityForResult(intent,20);}).show();}
 @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request!=20||result!=RESULT_OK||data==null||selected==null)return;Uri uri=data.getData();File source=selected;exporting=true;buttons();status.setText("Exportando originales…");new Thread(()->{String error=null;try(OutputStream raw=getContentResolver().openOutputStream(uri,"w")){if(raw==null)throw new IOException("Destino no disponible");try(java.util.zip.ZipOutputStream z=new java.util.zip.ZipOutputStream(raw)){z.setLevel(0);byte[] buf=new byte[262144];for(String name:new String[]{"video_original.mp4","recorrido.gpx"}){z.putNextEntry(new java.util.zip.ZipEntry(name));try(InputStream in=new FileInputStream(new File(source,name))){int n;while((n=in.read(buf))!=-1)z.write(buf,0,n);}z.closeEntry();}}}catch(Exception e){error=e.toString();}String msg=error;ui.post(()->{exporting=false;buttons();status.setText(msg==null?"Exportación terminada · originales conservados":"Error de exportación: "+msg);});}).start();}
 @Override protected void onPause(){super.onPause();if(recording||busy)finishRoute("Grabación finalizada al salir de la aplicación");}
 @Override protected void onDestroy(){finishRoute("Grabación finalizada");super.onDestroy();}
}
