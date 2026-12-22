#!/usr/bin/env python3
"""Előzetes v3 (a gépház feléledésével): fekete nyitás felirattal, néma monitor, LED, boot, emlékek (karácsony nélkül), elhalványulás, cím."""
import subprocess, glob
O='outputs/'
s05=glob.glob(O+'s05/2026-12-18T15-41-00*.mp4')[0]; s06=glob.glob(O+'s06/2026-12-18T15-41-43*.mp4')[0]
# (fájl, kezdet, képkocka, extra szűrő)
S=[(None,0,72,''),
   (s05,0.5,78,',fade=t=in:st=0:d=0.8'),(s06,0.5,66,''),
   (O+'s17/s17_szurkulat_v1.mp4',0.45,60,''),
   (O+'s32/gephaz_eletjel_v3.mp4',0.0,72,',crop=1200:674:320:130,scale=1920:1080:flags=lanczos,setsar=1,unsharp=5:5:0.5'),
   (O+'s18b/s18b_emlekek_v8.mp4',0.3,84,''),
   (O+'emlek/s21_emlek_v2.mp4',0.25,40,''),
   (O+'emlek/porges1_emlek_v13.mp4',2.5,36,''),
   (O+'emlek/porges1_emlek_v13.mp4',0.0,36,''),
   (O+'emlek/porges2_emlek_v10.mp4',0.0,36,''),
   (O+'emlek/s21_emlek_v2.mp4',2.1,36,''),
   (O+'s24/s24_szurkulat_v3.mp4',0.1,92,',fade=t=out:st=3.0:d=0.8'),
   (None,0,156,'')]
N=sum(s[2] for s in S); T=N/24
starts=[]; t=0
for s in S: starts.append(t/24); t+=s[2]
print('hossz',T,[round(x,2) for x in starts])
a=['ffmpeg','-loglevel','error','-y']; fc=[]
for i,(p,ss,n,x) in enumerate(S):
    if p: a+=['-ss',str(ss),'-i',p]
    else: a+=['-f','lavfi','-i','color=c=black:s=1920x1080:r=24']
    fc.append(f'[{i}:v]fps=24,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,format=yuv420p,trim=end_frame={n},setpts=PTS-STARTPTS{x}[v{i}]')
k=len(S)
fc.append(''.join(f'[v{i}]' for i in range(k))+f'concat=n={k}:v=1:a=0[base]')
fc.append(f"[base][{k+5}:v]overlay=enable='between(t,3,8.99)+between(t,{starts[11]},{starts[12]})',format=yuv420p,subtitles={O}elozetes/feliratok_v3.ass[v]")
led,pc,boot=starts[3],starts[4],starts[5]
a+=['-stream_loop','-1','-i','hang/szel-bokrok.mp3','-i','hang/led-kattanas.mp3','-i','hang/crt-bekapcsolas-puffanas-nelkul.mp3','-i','hang/zene-one-last-boot-v5.mp3']
a+=['-i','hang/pc-ventilator-hdd.mp3','-i',O+'elozetes/arnyek.png']
ms=lambda s:int(s*1000)
F='aformat=sample_rates=48000:channel_layouts=stereo,'
fc.append(f'[{k}:a]{F}atrim=0:{T},volume=2.5,afade=t=in:d=1,afade=t=out:st={boot}:d=3[w]')
fc.append(f'[{k+1}:a]{F}volume=3,adelay={ms(led+0.8)}:all=1[l]')
fc.append(f'[{k+2}:a]{F}volume=1.2,adelay={ms(boot)}:all=1[c]')
fc.append(f'[{k+3}:a]{F}atrim=0:{T-boot},volume=0.5,afade=t=in:d=1.5,afade=t=out:st={T-boot-3.5}:d=3.5,adelay={ms(boot)}:all=1[m]')
fc.append(f'[{k+4}:a]{F}atrim=0:6,volume=3.7,afade=t=in:d=0.4,afade=t=out:st=3:d=3,adelay={ms(pc+0.3)}:all=1[p]')
fc.append(f'[w][l][c][m][p]amix=inputs=5:normalize=0,apad,atrim=0:{T}[a]')
nyers=O+'elozetes/_nyers_v3.mp4'; out=O+'elozetes/One Last Boot - elozetes v3.mp4'
subprocess.run(a+['-filter_complex',';'.join(fc),'-map','[v]','-map','[a]','-frames:v',str(N),'-c:v','libx264','-preset','medium','-crf','17','-c:a','pcm_s16le','-f','matroska',nyers],check=True)
r=subprocess.run(['ffmpeg','-hide_banner','-i',nyers,'-vn','-af','ebur128','-f','null','-'],capture_output=True,text=True).stderr
I=float([l for l in r.splitlines() if l.strip().startswith('I:')][-1].split()[1]); g=-16-I; print('LUFS',I)
subprocess.run(['ffmpeg','-loglevel','error','-y','-i',nyers,'-c:v','copy','-af',f'volume={g}dB,alimiter=limit=0.8:level=false','-c:a','aac','-b:a','192k','-ar','48000','-movflags','+faststart',out],check=True)
