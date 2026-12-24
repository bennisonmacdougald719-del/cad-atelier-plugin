# -*- coding: utf-8 -*-
"""Add SolidWorks Insert > Annotations > Cosmetic Thread for all tapped ports (learned user rule L004)."""
import math,time
def add_cosmetic_threads(model, body, mod, log):
    # (name, Standard enum, Standard label, Size, major dia m, endcondition enum, depth m, note, edge center mm, edge radius mm)
    # Made-display threaded length is the drawing-confirmed 15 mm for all these tapped holes.
    targets=[
      ('M20-top-left', 8,'ISO','M20x1.5-6H',0.020,3,0.015,'M20x1.5-6H',(30.0,25.0,49.0),9.0),
      ('M20-top-right',8,'ISO','M20x1.5-6H',0.020,3,0.015,'M20x1.5-6H',(120.0,25.0,49.0),9.0),
      ('UNF-main-left', 0,'ANSI Inch','3/4-16 UNF',0.01905,3,0.015,'3/4-16 UNF-2B',(30.0,49.0,16.0),9.0),
      ('UNF-main-right',0,'ANSI Inch','3/4-16 UNF',0.01905,3,0.015,'3/4-16 UNF-2B',(120.0,49.0,16.0),9.0),
      ('UNF-end-left',  0,'ANSI Inch','3/4-16 UNF',0.01905,3,0.015,'3/4-16 UNF-2B',(1.0,25.0,25.5),9.0),
      ('UNF-end-right', 0,'ANSI Inch','3/4-16 UNF',0.01905,3,0.015,'3/4-16 UNF-2B',(149.0,25.0,25.5),9.0),
      ('M6-1',8,'ISO','M6x1.0-6H',0.006,3,0.015,'M6x1.0-6H',(6.0,6.0,0.0),3.0),
      ('M6-2',8,'ISO','M6x1.0-6H',0.006,3,0.015,'M6x1.0-6H',(144.0,6.0,0.0),3.0),
      ('M6-3',8,'ISO','M6x1.0-6H',0.006,3,0.015,'M6x1.0-6H',(6.0,44.0,0.0),3.0),
      ('M6-4',8,'ISO','M6x1.0-6H',0.006,3,0.015,'M6x1.0-6H',(144.0,44.0,0.0),3.0),
    ]
    circ=[]
    for eo in body.GetEdges():
      try:
        e=mod.IEdge(eo._oleobj_)
        cur=mod.ICurve(e.GetCurve()._oleobj_)
        if cur.IsCircle():
          cp=cur.CircleParams
          sp=e.GetCurveParams3().StartPoint
          circ.append((cp,sp))
      except Exception:
        continue
    def find_hit(ctr,rwant):
      for cp,sp in circ:
        x,y,z,ax,ay,az,r=cp
        if abs(x*1000-ctr[0])<0.05 and abs(y*1000-ctr[1])<0.05 and abs(z*1000-ctr[2])<0.05 and abs(r*1000-rwant)<0.05:
          return (cp,sp)
      return None
    matched=[]
    for t in targets:
      hit=find_hit(t[8],t[9])
      if hit is not None: matched.append((t,hit))
    if not matched:
      # Generic parts without the recognized tapped-hole pattern (e.g. valve spools) must not fail the pipeline.
      try: log('CosmeticThread skipped: no recognized tapped-hole target edges on this part')
      except Exception: pass
      return []
    added=[]
    for t,hit in matched:
      nm,std,stdname,size,dia,end,depth,note,ctr,rwant=t
      # L004: cosmetic-thread insertion only succeeds when the target hole is visible in the active view.
      # Initial import view shows the top and main-face holes; rotate for the two ends and bottom M6 mouths.
      if nm=='UNF-end-left':
        model.ShowNamedView2('*Left',3); time.sleep(0.45); model.ViewZoomtofit2(); time.sleep(0.25)
      elif nm=='UNF-end-right':
        model.ShowNamedView2('*Right',4); time.sleep(0.45); model.ViewZoomtofit2(); time.sleep(0.25)
      elif nm.startswith('M6'):
        model.ShowNamedView2('*Back',2); time.sleep(0.45); model.ViewZoomtofit2(); time.sleep(0.25)
      cp,sp0=hit; cx0,cy0,cz0,ax0,ay0,az0,r0=cp
      ok=False
      # Do not rely on the circle seam start point (cardinal points can be ambiguous to SelectByID2).
      # Try several non-cardinal points on the circle until one selects.
      for k in range(12):
        ang=0.31+0.47*k
        if abs(ax0)>0.5: px,py,pz=cx0,cy0+r0*math.cos(ang),cz0+r0*math.sin(ang)
        elif abs(ay0)>0.5: px,py,pz=cx0+r0*math.cos(ang),cy0,cz0+r0*math.sin(ang)
        else: px,py,pz=cx0+r0*math.cos(ang),cy0+r0*math.sin(ang),cz0
        model.ClearSelection2(True)
        ok=model.Extension.SelectByID2('','EDGE',px,py,pz,False,0,None,0)
        if ok: break
      if not ok: raise RuntimeError('CosmeticThread edge select failed: '+nm)
      ft=model.FeatureManager.InsertCosmeticThread3(std,stdname,size,dia,end,depth,note)
      if ft is None: raise RuntimeError('InsertCosmeticThread3 returned None: '+nm)
      added.append(nm)
      try: log('CosmeticThread OK '+nm+' feature='+str(ft.Name))
      except Exception: log('CosmeticThread OK '+nm)
    model.ClearSelection2(True)
    return added
