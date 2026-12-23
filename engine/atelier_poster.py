"""Automatic art direction, render treatment and poster layout for CAD Atelier."""
import os, sys, re, time, json, math, shutil, tempfile, hashlib, subprocess, html
from PIL import Image, ImageOps, ImageFilter
import numpy as np

THEMES = {
 'copper': dict(name_zh='松石铜光', name_en='VERDIGRIS & COPPER', bg='#f3eee4', ink='#12333a', hero1='#082831', hero2='#0b353d', hero3='#124b51', herohi='#309294', gold='#f3ad7a', accent='#d16a3d', accent2='#c4592d', teal='#0f5f64', teal2='#0b7772', panel='#fcf8f1', gblack='#092631', gmid='#5f8b98', gwhite='#f7fbf5'),
 'indigo': dict(name_zh='靛蓝银雾', name_en='INDIGO & SILVER', bg='#eef1f4', ink='#112b45', hero1='#061729', hero2='#0a2944', hero3='#174864', herohi='#3f87ad', gold='#f3c387', accent='#d9894f', accent2='#c96c39', teal='#1c5679', teal2='#2a7398', panel='#f9fbfd', gblack='#06192c', gmid='#728fa9', gwhite='#f5f8fc'),
 'oxblood': dict(name_zh='朱砂暖沙', name_en='OXBLOOD & SAND', bg='#f4ede5', ink='#382329', hero1='#2a1018', hero2='#441c27', hero3='#60313b', herohi='#a65e64', gold='#f2bd9b', accent='#c46d4c', accent2='#b95839', teal='#74414a', teal2='#965c63', panel='#fbf7f0', gblack='#24141b', gmid='#956d75', gwhite='#fcf3eb'),
}
BUCKETS = {
 'compact': ('COMPACT FORM', '紧凑体'), 'elongated': ('ELONGATED FORM', '修长体'), 'plate': ('PLATE-LIKE FORM', '薄板形体'), 'general': ('BALANCED FORM', '均衡形体')
}
HEADLINES = {
 'compact': ('紧凑成形，', '三向皆有轮廓。'),
 'elongated': ('沿着长轴，', '一件实体从容展开。'),
 'plate': ('轻薄之间，', '轮廓依然清晰。'),
 'general': ('三向轮廓，', '汇成一件实体。')
}

def fmt(v):
    try: x=float(v)
    except: return str(v)
    if abs(x-round(x))<0.005 and abs(x)<1e12: return f'{int(round(x)):,}'
    s=f'{x:,.2f}'.rstrip('0').rstrip('.')
    return s

def clean_filename(s):
    return re.sub(r'[<>:"/\\|?*\r\n]+','_',s).strip(' .') or 'model'

def choose_shape(extents):
    dx,dz,dy=extents
    ordered=sorted([dx,dz,dy]); mn,md,mx=ordered
    if mn/md < 0.36: bucket='plate'; theme='oxblood'
    elif mx/md >= 1.8: bucket='elongated'; theme='indigo'
    elif mx/mn < 1.6: bucket='compact'; theme='copper'
    else: bucket='general'; theme='copper'
    return bucket,theme

def remove_origin_mark(im):
    a=np.asarray(im.convert('RGB')).astype(np.int16)
    blue=(a[:,:,2]>a[:,:,0]+15)&(a[:,:,2]>a[:,:,1]+10)
    g=im.convert('L')
    if blue.sum()>0 and blue.mean()<0.02:
        gd=np.array(g)
        dil=np.array(Image.fromarray((blue.astype('uint8')*255)).filter(ImageFilter.MaxFilter(9)))>0
        med=np.array(g.filter(ImageFilter.MedianFilter(15)))
        gd[dil]=med[dil]; g=Image.fromarray(gd)
    return g

def content_bbox(gray):
    L=np.asarray(gray)
    h,w=L.shape
    borders=np.concatenate([L[:12,:].ravel(),L[-12:,:].ravel(),L[:,:12].ravel(),L[:,-12:].ravel()])
    bg=float(np.median(borders)); thresh=min(205,bg-7)
    ys,xs=np.where(L<thresh)
    if len(xs)==0: return (0,0,w,h)
    return (int(xs.min()),int(ys.min()),int(xs.max())+1,int(ys.max())+1)

def tint_and_clean(bmp, theme):
    im=Image.open(bmp).convert('RGB'); g=remove_origin_mark(im)
    col=ImageOps.colorize(g,black=theme['gblack'],white=theme['gwhite'],mid=theme['gmid'],midpoint=122)
    return col,g

def crop_to_aspect(col,bbox,imgwh,target_aspect,pad_ratio,outsize):
    x0,y0,x1,y1=bbox; W,H=imgwh
    bw=x1-x0; bh=y1-y0; pad=int(max(bw,bh)*pad_ratio)
    cx=(x0+x1)/2; cy=(y0+y1)/2
    reqw=bw+2*pad; reqh=bh+2*pad
    if reqw/reqh > target_aspect: cw=reqw; ch=cw/target_aspect
    else: ch=reqh; cw=ch*target_aspect
    # expand/clamp inside image while keeping center as far as possible
    if cw>W: cw=W; ch=cw/target_aspect
    if ch>H: ch=H; cw=ch*target_aspect
    left=int(round(cx-cw/2)); top=int(round(cy-ch/2))
    left=max(0,min(W-int(cw),left)); top=max(0,min(H-int(ch),top))
    right=left+int(round(cw)); bottom=top+int(round(ch))
    out=col.crop((left,top,right,bottom)).resize(outsize,Image.Resampling.LANCZOS)
    return out

def make_renders(task,stats):
    out=task['output_dir']; theme=THEMES[stats['theme']]
    for key in ('iso','front','right','top'):
        bmp=stats['_shots'][key]; col,g=tint_and_clean(bmp,theme); bbox=content_bbox(g)
        if key=='iso':
            tile=crop_to_aspect(col,bbox,(col.width,col.height),360/431,0.085,(760,910)); tile.save(os.path.join(out,'hero_render.png'))
            orb=crop_to_aspect(col,bbox,(col.width,col.height),1.0,0.12,(520,520)); orb.save(os.path.join(out,'iso_orb.png'))
        else:
            tile=crop_to_aspect(col,bbox,(col.width,col.height),1.0,0.10,(820,820)); tile.save(os.path.join(out,'view_'+key+'.png'))

def build_html(task,stats,theme,bucket):
    w,d,h=stats['extents_mm']; faces=stats['faces']; edges=stats['edges']; bodies=stats['solid_bodies']
    vol=stats['volume_mm3']; area=stats['surface_area_mm2']; volcm=vol/1000; areacm=area/100
    if volcm>=1: voltext=f'{volcm:,.1f}'; volunit='cm³'
    else: voltext=f'{vol:,.0f}'; volunit='mm³'
    if areacm>=1: atext=f'{areacm:,.1f}'; aunit='cm²'
    else: atext=f'{area:,.0f}'; aunit='mm²'
    bboxvol=(stats['extents_xyz_mm'][0]*stats['extents_xyz_mm'][1]*stats['extents_xyz_mm'][2])/1000
    fill=100*vol/(bboxvol*1000) if bboxvol>0 else 0
    mx=max(stats['extents_xyz_mm']); mn=min(stats['extents_xyz_mm']); ratio=mx/mn if mn else 0
    title=html.escape(task['title']); showtitle=title[:24]
    tsize=58
    if len(task['title'])>8: tsize=58-(len(task['title'])-8)*2.5
    tsize=max(tsize,34)
    _,bucket_zh=BUCKETS[bucket]
    l1,l2=HEADLINES[bucket]
    bucket_en=BUCKETS[bucket][0]
    date=time.strftime('%Y.%m.%d')
    hash6=stats['source_hash'][:6].upper()
    mem=task.get('memory_revision',1)
    note=html.escape(task.get('drawing_notes','').strip())
    memo='本图只陈述由 STEP 实测的几何事实，未自动推断图纸公差、材料或孔功能；标注优先，缺项或冲突先询用户并记入工坊记忆。'
    if note: memo='图纸确认信息：'+note+'。几何仍以STEP模型为准；如有冲突，请指出后由工坊记录更正。'
    meta_right=f'ATELIER · {date} <span class="dot"></span> HASH {hash6} <span class="dot"></span> PLAYBOOK v{mem}'
    # theme CSS vars + card palette
    cs={
      'BG':theme['bg'],'INK':theme['ink'],'HERO1':theme['hero1'],'HERO2':theme['hero2'],'HERO3':theme['hero3'],'HEROHI':theme['herohi'],'GOLD':theme['gold'],'ACCENT':theme['accent'],'ACCENT2':theme['accent2'],'TEAL':theme['teal'],'TEAL2':theme['teal2'],'PANEL':theme['panel'],
      'TSIZE':str(tsize),'TITLE':showtitle,
      'KICKER':'CAD ATELIER · STEP 三维模型工坊',
      'ENKICK':'MODEL PORTRAIT / '+date,
      'LATIN':'STRUCTURE STUDY · '+hash6,
      'BODIES':str(bodies).zfill(2),'FACES':str(faces),'EDGES':str(edges),
      'BUCKETEN':bucket_en,'BUCKETZH':bucket_zh,
      'HL1':html.escape(l1),'HL2':html.escape(l2),
      'PARA':html.escape('以 STEP 实体为唯一几何依据：由 '+str(bodies)+' 个实体、'+str(faces)+' 个面围合；三向包络 '+fmt(w)+'\u00a0×\u00a0'+fmt(d)+'\u00a0×\u00a0'+fmt(h)+'\u00a0mm。几何不改写，色彩与版式负责讲述它的秩序。'),
      'W':fmt(w),'D':fmt(d),'H':fmt(h),'FACES_S':fmt(faces),'EDGES_S':fmt(edges),
      'THEMEZH':theme['name_zh'],'THEMEEN':theme['name_en'],
      'VOLTEXT':voltext,'VOLUNIT':volunit,'AREATEXT':atext,'AREAUNIT':aunit,'FILL':f'{fill:.1f}','RATIO':f'{ratio:.2f}',
      'BBVOL':f'{(stats["extents_xyz_mm"][0]*stats["extents_xyz_mm"][1]*stats["extents_xyz_mm"][2])/1000:,.0f}',
      'WXD':'宽 W × 深 D','WXH':'宽 W × 高 H','DXH':'深 D × 高 H',
      'NOTE':memo,'META':meta_right,
    }
    tpl=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'poster_template.html'),encoding='utf-8').read()
    for k,v in cs.items(): tpl=tpl.replace('@@'+k+'@@',str(v))
    return tpl

def edge_screenshot(browser,html_path,out_png,tmpdir):
    profile=tempfile.mkdtemp(prefix='profile-',dir=tmpdir)
    args=[browser,'--headless=new','--disable-gpu','--hide-scrollbars','--no-sandbox','--allow-file-access-from-files',f'--user-data-dir={profile}','--force-device-scale-factor=2','--window-size=1200,1520',f'--screenshot={out_png}','file:///'+html_path.replace('\\','/')]
    r=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=100)
    for _ in range(80):
        if os.path.exists(out_png) and os.path.getsize(out_png)>10000: break
        time.sleep(.25)
    if not os.path.exists(out_png): raise RuntimeError('Edge did not write poster screenshot: '+r.stderr.decode('utf-8','ignore')[-1000:])
    try: shutil.rmtree(profile,ignore_errors=True)
    except Exception: pass

def build_poster(task,stats):
    theme_name=stats['theme']; theme=THEMES[theme_name]; bucket=stats['bucket']
    out=task['output_dir']; os.makedirs(out,exist_ok=True)
    make_renders(task,stats)
    work=tempfile.mkdtemp(prefix='cadatelier-web-')
    # temp copies of images + html
    for name in ('hero_render.png','iso_orb.png','view_front.png','view_right.png','view_top.png'):
        shutil.copyfile(os.path.join(out,name),os.path.join(work,name))
    htmlout=build_html(task,stats,theme,bucket)
    hp=os.path.join(work,'poster.html'); open(hp,'w',encoding='utf-8').write(htmlout)
    rawpng=os.path.join(work,'poster.png')
    edge_screenshot(task['browser'],hp,rawpng,work)
    im=Image.open(rawpng).convert('RGB')
    if im.size != (2400,3040): print('poster size unexpected '+str(im.size),file=sys.stderr)
    safe=clean_filename(task['title'])
    png=os.path.join(out,safe+'_结构海报.png'); jpg=os.path.join(out,safe+'_结构海报.jpg')
    im.save(png,dpi=(300,300),optimize=True); im.save(jpg,quality=94,subsampling=0,dpi=(300,300),optimize=True)
    # keep a reusable source page with relative assets in output
    try:
        shutil.copyfile(hp,os.path.join(out,'poster.html'))
    except Exception: pass
    shutil.rmtree(work,ignore_errors=True)
    return png,jpg