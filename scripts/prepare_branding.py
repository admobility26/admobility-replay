from pathlib import Path
from PIL import Image, ImageOps, ImageDraw, ImageFont
import shutil
root=Path(__file__).resolve().parents[1]
src=root/"AD Mobility.png"
image=Image.open(src).convert("RGBA")
def square(n, inset=0.88):
    canvas=Image.new("RGBA",(n,n),"#ffffff")
    logo=ImageOps.contain(image,(round(n*inset),round(n*inset)),Image.Resampling.LANCZOS)
    canvas.alpha_composite(logo,((n-logo.width)//2,(n-logo.height)//2))
    return canvas.convert("RGB")
res=root/"app/src/main/res"
for density,n in [("mdpi",48),("hdpi",72),("xhdpi",96),("xxhdpi",144),("xxxhdpi",192)]:
    folder=res/("mipmap-"+density);folder.mkdir(parents=True,exist_ok=True)
    square(n).save(folder/"ic_launcher.png")
    square(round(n*108/48),0.60).save(folder/"ic_launcher_foreground.png")
folder=res/"drawable-nodpi";folder.mkdir(parents=True,exist_ok=True)
square(512).save(folder/"brand_logo.png")
out=root/"play-assets";out.mkdir(exist_ok=True)
square(512).save(out/"icon-512.png")
banner=Image.new("RGB",(1024,500),"#082e40")
logo=square(350)
banner.paste(logo,(55,75))
draw=ImageDraw.Draw(banner)
fontpath="/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
font=ImageFont.truetype(fontpath,64) if Path(fontpath).exists() else ImageFont.load_default(size=64)
small=ImageFont.truetype(fontpath,25) if Path(fontpath).exists() else ImageFont.load_default(size=25)
draw.text((455,157),"AD Replay",font=font,fill="#ffffff")
draw.text((460,245),"Vídeo y GPS sincronizados",font=small,fill="#75d9a8")
draw.text((460,290),"Formación vial",font=small,fill="#ffffff")
banner.save(out/"feature-1024x500.png")
