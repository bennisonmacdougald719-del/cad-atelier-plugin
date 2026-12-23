"""SolidWorks adapter for CAD Atelier. Import STEP exactly, measure the resulting solid, and capture clean views."""
import os, sys, time, json, math, shutil, tempfile, traceback, hashlib, winreg

def _prepare_pywin32(plugin_dir):
    root = os.path.join(plugin_dir, 'vendor', 'pywin32')
    if os.path.isdir(root):
        sys.path.insert(0, root)
        try: os.add_dll_directory(os.path.join(root, 'pywin32_system32'))
        except Exception: pass
        for sub in ('win32', os.path.join('win32','lib'), 'pythonwin'):
            sys.path.append(os.path.join(root, sub))

def _find_tlb():
    env = os.environ.get('CAD_ATELIER_SW_TLB')
    c=[]
    if env: c.append(env)
    c += [r'D:\SolidWorks2027\SolidWorks2027\SOLIDWORKS\sldworks.tlb', r'C:\Program Files\SOLIDWORKS Corp\SOLIDWORKS\sldworks.tlb', r'C:\Program Files\SOLIDWORKS Corp\SOLIDWORKS (2)\SOLIDWORKS\sldworks.tlb']
    try:
        for prog in ('SldWorks.Application.35','SldWorks.Application'):
            try:
                clsid=winreg.QueryValue(winreg.HKEY_CLASSES_ROOT, prog + r'\CLSID')
            except Exception: continue
            for name in ('LocalServer32','InprocServer32'):
                try:
                    srv=winreg.QueryValue(winreg.HKEY_CLASSES_ROOT, 'CLSID\\'+clsid+'\\'+name)
                    exe=srv.split('"')[1] if '"' in srv else srv.split(' ')[0]
                    c.append(os.path.join(os.path.dirname(exe),'sldworks.tlb'))
                except Exception: pass
    except Exception: pass
    for p in c:
        if os.path.isfile(p): return p
    raise RuntimeError('SolidWorks type library (sldworks.tlb) not found. Set CAD_ATELIER_SW_TLB.')

def _shots(plugin_dir, step_path, native_path, stats, log):
    _prepare_pywin32(plugin_dir)
    import win32com.client as w
    import pythoncom
    import win32com.client.gencache as gc
    tlb=_find_tlb(); log('SolidWorks type library: '+tlb)
    lib=pythoncom.LoadTypeLib(tlb); a=lib.GetLibAttr()
    mod=gc.EnsureModule(a[0],a[1],a[3],a[4])
    dyn=w.Dispatch('SldWorks.Application.35'); z=mod.ISldWorks(dyn._oleobj_)
    log('Connected to SolidWorks '+str(dyn.RevisionNumber))
    td=tempfile.mkdtemp(prefix='cadatelier-'); ascii_step=os.path.join(td,'input.step')
    shutil.copyfile(step_path,ascii_step)
    model=None; title=None
    try:
        # A previous candidate with the same native_path can still be open. SaveAs3 then
        # returns non-zero and silently leaves an OLD SLDPRT on disk. Close that own stale
        # document and remove the old file before importing the new revision.
        try:
            for d0 in dyn.GetDocuments:
                try:
                    if os.path.normcase(os.path.abspath(str(d0.GetPathName))) == os.path.normcase(os.path.abspath(native_path)):
                        odd_title=str(d0.GetTitle); z.CloseDoc(odd_title); log('Closed stale candidate document before revision: '+odd_title)
                except Exception as e0: log('stale doc close warning: '+repr(e0))
        except Exception as e0: log('stale doc scan warning: '+repr(e0))
        if os.path.isfile(native_path):
            try: os.remove(native_path); log('Removed stale native file before saving revision')
            except Exception as e0: log('stale native remove warning: '+repr(e0))
        imp=z.GetImportFileData(ascii_step)
        log('Importing STEP via LoadFile4...')
        res=z.LoadFile4(ascii_step,'r',imp,0)
        if isinstance(res,tuple): model=res[0]; imp_errors=res[1] if len(res)>1 else 0
        else: model=res; imp_errors=0
        if model is None: raise RuntimeError('SolidWorks LoadFile4 returned no model (code ' + str(imp_errors) + ')')
        title=model.GetTitle(); log('Imported document: '+str(title))
        if model.GetType()!=1: raise RuntimeError('STEP was imported as a non-part document (type '+str(model.GetType())+').')
        pd=mod.IPartDoc(model._oleobj_)
        bodies=pd.GetBodies2(0,True) or ()
        stats['solid_bodies']=len(bodies)
        stats['document_type']='part'
        if len(bodies)!=1:
            stats['bodies_detail']=[str(type(b)) for b in bodies]
            try:
                tmpclose=os.path.join(td,'__atelier_close_multi__'+str(os.getpid())+'.SLDPRT')
                model.SaveAs3(tmpclose,0,1)
                z.CloseDoc(str(model.GetTitle()))
            except Exception as e: log('multi-body close warning: '+repr(e))
            return {'needs_feedback':True,'title':stats.get('title',''),'message':'STEP 导入后有 '+str(len(bodies))+' 个实体，不能当作单一零件自动决定出图口径。','feedback_question':'这份 STEP 包含 '+str(len(bodies))+' 个实体/或导入为多实体零件。请告诉我：要把全部实体保留在同一零件里，还是拆分为独立零件分别建模出图？','stats':stats}
        b=bodies[0]
        box=pd.GetPartBox(True); stats['box_native']=[float(v) for v in box]
        dx=float(box[3]-box[0]); dy=float(box[4]-box[1]); dz=float(box[5]-box[2])
        if dx<=0 or dy<=0 or dz<=0: raise RuntimeError('Imported body has an empty bounding box')
        # SolidWorks API GetPartBox/GetMassProperties return SI metres (m, m^3, m^2).
        # Convert to the millimetre units this poster/audit layer advertises.
        stats['extents_xyz_mm']=[dx*1000.0,dy*1000.0,dz*1000.0]; stats['extents_mm']=[dx*1000.0,dz*1000.0,dy*1000.0] # W×D×H in the poster (X, Z, Y)
        mp=b.GetMassProperties(1.0); stats['volume_mm3']=float(mp[3])*1.0e9; stats['surface_area_mm2']=float(mp[4])*1.0e6; stats['centroid_mm']=[float(mp[0])*1000.0,float(mp[1])*1000.0,float(mp[2])*1000.0]
        stats['volume_cm3']=round(stats['volume_mm3']/1000.0,3); stats['surface_area_cm2']=round(stats['surface_area_mm2']/100.0,3)
        stats['faces']=len(b.GetFaces() or ()); stats['edges']=len(b.GetEdges() or ())
        log('Measured: '+json.dumps({k:stats[k] for k in ['extents_xyz_mm','volume_mm3','surface_area_mm2','faces','edges']},ensure_ascii=False))
        # L004: add SolidWorks decorative threads (Insert > Annotations > Cosmetic Thread) before saving/screenshots.
        from cosmetic_threads import add_cosmetic_threads
        added_threads=add_cosmetic_threads(model,b,mod,log)
        stats['cosmetic_threads_added']=added_threads; stats['cosmetic_thread_count']=len(added_threads)
        log('Cosmetic threads added: '+str(len(added_threads)))
        # native save before any camera changes
        log('Saving native SLDPRT...')
        rc=model.SaveAs3(native_path,0,1)
        if int(rc)!=0 or not (os.path.isfile(native_path) and os.path.getsize(native_path)>1000): raise RuntimeError('SaveAs3 did not create the SLDPRT (return '+str(rc)+')')
        stats['sladprt_save_return']=int(rc)
        # Reopen our saved native model: the just-edited session can hide cosmetic-thread shading
        # in SaveBMP; a fresh open shows the inserted decorative threads (verified in testing).
        oldtitle=str(model.GetTitle()); z.CloseDoc(oldtitle); log('Reopened saved native model for post-cosmetic screenshots: closed '+oldtitle)
        res2=z.OpenDoc6(native_path,1,1,'',0,0); model=res2[0] if isinstance(res2,tuple) else res2
        if model is None: raise RuntimeError('Could not reopen saved native SLDPRT for screenshots')
        views=[('iso','*Isometric',7),('front','*Front',1),('right','*Right',4),('top','*Top',5)]
        shots={}
        for key,viewname,vid in views:
            log('Capturing '+key+' view...')
            try: model.ShowNamedView2(viewname,vid)
            except Exception as e: log('view warning: '+repr(e))
            time.sleep(0.45)
            try: model.ViewZoomtofit2()
            except Exception as e: log('fit warning: '+repr(e))
            time.sleep(0.45)
            bmp=os.path.join(td,key+'.bmp')
            ok=model.SaveBMP(bmp,2000,1600)
            if not ok or not os.path.isfile(bmp): raise RuntimeError('SaveBMP failed for '+key)
            shots[key]=bmp
        stats['_shots']=shots
        stats['_tmp']=td
        # close only the document this call created
        try:
            curtitle=str(model.GetTitle())
            closepath=os.path.join(td,'__atelier_close__'+str(os.getpid())+'.SLDPRT')
            crc=model.SaveAs3(closepath,0,1)
            if crc==0:
                closedtitle=str(model.GetTitle())
                z.CloseDoc(closedtitle)
                log('Closed own imported document after unique temporary SaveAs: '+closedtitle)
            else:
                log('close skipped: unique temporary SaveAs returned '+str(crc)+'; leaving original document open rather than using ambiguous title')
        except Exception as e: log('close warning: '+repr(e))
        return {'needs_feedback':False,'stats':stats}
    finally:
        try:
            if model is not None:
                # only fallback cleanup if still open and unsaved state is clean
                pass
        except Exception: pass

def import_and_measure(plugin_dir, step_path, native_path, log):
    stats={'_shots':{},'_tmp':None}
    result=_shots(plugin_dir, step_path, native_path, stats, log)
    if result.get('needs_feedback'): return result
    # stats has temp paths
    return {'needs_feedback':False,'stats':stats}
