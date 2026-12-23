#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""CAD Atelier one-shot pipeline: STEP -> verified SolidWorks SLDPRT -> authored render poster."""
import os, sys, json, time, hashlib, traceback, shutil

HERE=os.path.dirname(os.path.abspath(__file__)); PLUGIN_DIR=os.path.dirname(HERE)
sys.path.insert(0,HERE)

def sha256(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''): h.update(chunk)
    return h.hexdigest()

def main():
    arg=sys.argv
    if '--task' not in arg: raise SystemExit('usage: run_pipeline.py --task task.json')
    task=json.load(open(arg[arg.index('--task')+1],encoding='utf-8'))
    out=task['output_dir']; os.makedirs(out,exist_ok=True)
    logp=os.path.join(out,'pipeline.log')
    def log(s):
        with open(logp,'a',encoding='utf-8') as f: f.write(time.strftime('%H:%M:%S ')+str(s)+'\n')
    sys.stdout.reconfigure(encoding='utf-8')
    try:
        import atelier_poster as ap
        import sw_pipeline as swp
        log('CAD Atelier pipeline start; '+task['title'])
        stats={'title':task['title'],'source_step':task['step_path'],'source_hash':sha256(task['step_path']),'renderer':'SolidWorks 2027'}
        native=os.path.join(out,ap.clean_filename(task['title'])+'.SLDPRT')
        res=swp.import_and_measure(PLUGIN_DIR,task['step_path'],native,log)
        if res.get('needs_feedback'):
            for k in ('title','solid_bodies','document_type'): stats[k]=res['stats'].get(k)
            print(json.dumps({'status':'needs_feedback','title':task['title'],'message':res['message'],'feedback_question':res['feedback_question'],'artifacts':{},'geometry':{}},ensure_ascii=False))
            return
        stats.update(res['stats']); stats['native_model']=native
        # integrity check
        for k in ('extents_mm','volume_mm3','surface_area_mm2','faces','edges','solid_bodies','source_hash'):
            if k not in stats: raise RuntimeError('Missing measured field: '+k)
        if stats['solid_bodies']!=1: raise RuntimeError('Expected one body')
        bucket,auto_theme=ap.choose_shape(stats['extents_mm']); stats['bucket']=bucket
        requested=str(task.get('theme') or 'auto')
        theme=auto_theme if requested=='auto' else (requested if requested in ap.THEMES else auto_theme)
        stats['theme']=theme; stats['theme_label']=ap.THEMES[theme]['name_zh']; stats['theme_label_en']=ap.THEMES[theme]['name_en']
        stats['auto_chosen_theme']=auto_theme; stats['extents_mm']=[round(float(x),3) for x in stats['extents_mm']]
        stats['extents_xyz_mm']=[round(float(x),3) for x in stats['extents_xyz_mm']]
        stats['volume_cm3']=round(float(stats['volume_mm3'])/1000,3); stats['surface_area_cm2']=round(float(stats['surface_area_mm2'])/100,3)
        # trim note to fit poster; full text stays in manifest if supplied
        task['_full_drawing_notes']=task.get('drawing_notes','')
        if task.get('drawing_notes'):
            task_note=task['drawing_notes']
            if len(task_note)>62: task['drawing_notes']=task_note[:60]+'…'
        log('Building auto-designed poster with theme '+theme+' ...')
        png,jpg=ap.build_poster(task,stats)
        log('Poster written '+png)
        stats_clean={k:v for k,v in stats.items() if not k.startswith('_')}
        artifacts={'native_model':native,'poster_png':png,'poster_jpg':jpg,'manifest':os.path.join(out,'manifest.json'),'poster_html':os.path.join(out,'poster.html'),'views':[os.path.join(out,x) for x in ('hero_render.png','view_front.png','view_top.png','view_right.png')]}
        manifest={'schema':'cad-atelier/step-to-poster/v1','status':'ready','created_at':time.strftime('%Y-%m-%dT%H:%M:%S%z'),'title':task['title'],'theme':theme,'theme_label':ap.THEMES[theme]['name_zh'],'bucket':bucket,'geometry':stats_clean,'artifacts':artifacts,'fidelity':{'geometry_source':'STEP imported through SolidWorks LoadFile4 without remodeling','annotations':'only measured facts; no invented tolerances/materials/hole functions','memory_revision':task.get('memory_revision',1)},'drawing_notes':task.get('_full_drawing_notes','')}
        stats_clean['drawing_notes']=task.get('_full_drawing_notes','')
        json.dump(manifest,open(os.path.join(out,'manifest.json'),'w',encoding='utf-8'),ensure_ascii=False,indent=2)
        # cleanup screenshot temp dir
        td=stats.get('_tmp')
        if td:
            try: shutil.rmtree(td,ignore_errors=True)
            except: pass
        print(json.dumps({'status':'ready','title':task['title'],'message':'已生成 SolidWorks 原生模型与自动设计海报。','artifacts':artifacts,'geometry':stats_clean},ensure_ascii=False))
    except Exception as e:
        log('ERROR '+repr(e)+'\n'+traceback.format_exc())
        print(json.dumps({'status':'error','title':task.get('title',''),'message':str(e),'feedback_question':'','artifacts':{},'geometry':{}},ensure_ascii=False))
        traceback.print_exc(file=sys.stderr)
if __name__=='__main__': main()
