package com.admobility26.replay;
import android.bluetooth.*;import android.bluetooth.le.*;import android.content.*;import android.os.*;import java.util.*;import java.nio.*;
final class RaceBox {
 interface Listener{void point(long us,double lat,double lon,double speed);void status(String s);}
 final Context ctx;final Listener listener;BluetoothGatt gatt;BluetoothLeScanner scanner;boolean closed;byte[] pending=new byte[0];
 static UUID uuid(String s){return UUID.fromString(s);}
 RaceBox(Context c,Listener l){ctx=c;listener=l;}
 final ScanCallback scan=new ScanCallback(){public void onScanResult(int t,ScanResult r){String n=r.getScanRecord()==null?null:r.getScanRecord().getDeviceName();if(n!=null&&n.toLowerCase(Locale.ROOT).contains("racebox")&&gatt==null&&!closed){scanner.stopScan(this);gatt=r.getDevice().connectGatt(ctx,false,callback,BluetoothDevice.TRANSPORT_LE);}}};
 void start(){closed=false;try{BluetoothManager m=ctx.getSystemService(BluetoothManager.class);scanner=m.getAdapter().getBluetoothLeScanner();if(scanner==null){listener.status("Bluetooth apagado");return;}scanner.startScan(scan);listener.status("Buscando RaceBox");}catch(Exception e){listener.status("Bluetooth no disponible");}}
 final BluetoothGattCallback callback=new BluetoothGattCallback(){
 public void onConnectionStateChange(BluetoothGatt g,int s,int state){if(closed)return;if(state==BluetoothProfile.STATE_CONNECTED){g.discoverServices();}else if(state==BluetoothProfile.STATE_DISCONNECTED){g.close();gatt=null;listener.status("GPS desconectado");new Handler(Looper.getMainLooper()).postDelayed(()->{if(!closed)start();},2000);}}
 public void onServicesDiscovered(BluetoothGatt g,int status){BluetoothGattService svc=g.getService(uuid("6e400001-b5a3-f393-e0a9-e50e24dcca9e"));if(svc==null){listener.status("Servicio RaceBox no encontrado");return;}BluetoothGattCharacteristic c=svc.getCharacteristic(uuid("6e400003-b5a3-f393-e0a9-e50e24dcca9e"));if(c==null)return;g.setCharacteristicNotification(c,true);BluetoothGattDescriptor d=c.getDescriptor(uuid("00002902-0000-1000-8000-00805f9b34fb"));if(d!=null){d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);g.writeDescriptor(d);}listener.status("RaceBox conectado");}
 public void onCharacteristicChanged(BluetoothGatt g,BluetoothGattCharacteristic c){parse(c.getValue());}
 };
 synchronized void parse(byte[] chunk){if(chunk==null)return;byte[] all=Arrays.copyOf(pending,pending.length+chunk.length);System.arraycopy(chunk,0,all,pending.length,chunk.length);int i=0;
 while(i+6<=all.length){if((all[i]&255)!=181||(all[i+1]&255)!=98){i++;continue;}int len=(all[i+4]&255)|((all[i+5]&255)<<8);if(len>1024){i++;continue;}if(i+len+8>all.length)break;int a=0,b=0;for(int j=i+2;j<i+6+len;j++){a=(a+(all[j]&255))&255;b=(b+a)&255;}if(a==(all[i+6+len]&255)&&b==(all[i+7+len]&255)&&(all[i+2]&255)==255&&all[i+3]==1&&len==80){ByteBuffer q=ByteBuffer.wrap(all,i+6,len).slice().order(ByteOrder.LITTLE_ENDIAN);if((q.get(20)&255)>=3)listener.point(SystemClock.elapsedRealtimeNanos()/1000,q.getInt(28)/1e7,q.getInt(24)/1e7,q.getInt(48)*0.0036);}i+=len+8;}
 pending=Arrays.copyOfRange(all,i,all.length);}
 void stop(){closed=true;try{if(scanner!=null)scanner.stopScan(scan);if(gatt!=null){gatt.disconnect();gatt.close();gatt=null;}}catch(Exception ignored){}}
}
