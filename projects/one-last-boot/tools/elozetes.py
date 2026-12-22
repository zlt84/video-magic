#!/usr/bin/env python3
"""30 mp-es hírfolyam-előzetes (hirdetéshez): hang nélkül is érthető feliratokkal, a végén címkártya."""
import subprocess
O='outputs/'
segs=[(O+'s17/s17_szurkulat_v1.mp4',0.8,3.2),(O+'s18b/s18b_emlekek_v8.mp4',0.4,5.5),
      (O+'emlek/s19_emlek.mp4',1.0,1.5),(O+'emlek/porges1_emlek_v13.mp4',0.9,1.0),(O+'emlek/porges1_emlek_v13.mp4',3.5,1.0),
      (O+'emlek/s21_emlek_v2.mp4',0.3,1.3),(O+'emlek/porges2_emlek_v10.mp4',0.8,1.0),(O+'emlek/porges3_emlek_v10.mp4',3.3,1.0),
      (O+'emlek/porges3_emlek_v10.mp4',5.8,1.0),(O+'s24/s24_szurkulat_v3.mp4',0.2,3.6),(O+'s26/s26_elsotetul.mp4',0.0,2.4)]
TOTAL=30.0
args=['ffmpeg','-loglevel','error','-y']
fc=[]
for i,(p,ss,d) in enumerate(segs):
    args+=['-ss',str(ss),'-t',str(d),'-i',p]
    fc.append(f'[{i}:v]fps=24,scale=1920:1080,setsar=1,format=yuv420p,trim=0:{d},setpts=PTS-STARTPTS[v{i}]')
used=sum(d for _,_,d in segs); n=len(segs)
args+=['-f','lavfi','-t',f'{TOTAL-used:.3f}','-i','color=c=black:s=1920x1080:r=24']
fc.append(f'[{n}:v]format=yuv420p,setsar=1[v{n}]')
fc.append(''.join(f'[v{i}]' for i in range(n+1))+f'concat=n={n+1}:v=1:a=0,subtitles=outputs/elozetes/feliratok.ass[v]')
m=n+1
args+=['-i','hang/zene-one-last-boot-v5.mp3','-i','hang/led-kattanas.mp3','-i','hang/crt-bekapcsolas-puffanas-nelkul.mp3']
fc.append(f'[{m}:a]atrim=0:{TOTAL},asetpts=PTS-STARTPTS,volume=0.6,afade=t=in:d=0.8,afade=t=out:st={TOTAL-3}:d=3[mu]')
fc.append(f'[{m+1}:a]volume=1.2,adelay=450|450[led]')
fc.append(f'[{m+2}:a]volume=0.9,adelay=3300|3300[crt]')
fc.append(f'[mu][led][crt]amix=inputs=3:normalize=0,apad,atrim=0:{TOTAL},loudnorm=I=-16:TP=-1.5[a]')
args+=['-filter_complex',';'.join(fc),'-map','[v]','-map','[a]','-t',str(TOTAL),'-c:v','libx264','-preset','medium','-crf','17','-c:a','aac','-b:a','192k','-ar','48000','-movflags','+faststart',O+'elozetes/One Last Boot - elozetes.mp4']
subprocess.run(args,check=True); print('ok',used)
