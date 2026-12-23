/** Host entry for CAD Atelier v1.1 — per-part audit -> user approval -> method promotion. */
import { generateFromStep, formatReady, auditFromInput, reviewFromInput, intakeFromInput, playbookFromMemory, formatAudit, formatReview, formatIntake, formatPlaybook, learn, memorySummary } from './lib/orchestrator-v3.js';

export const name = 'cad-atelier';
export const inject = ['tools'];

const INTAKE_SCHEMA = { type:'object', additionalProperties:false, required:['ok','status','message','intake_id','question_count','revision','questions','next_step'], properties:{ ok:{type:'boolean'}, status:{type:'string'}, message:{type:'string'}, intake_id:{type:'string'}, question_count:{type:'integer'}, revision:{type:'integer'}, questions:{type:'array',items:{type:'string'}}, next_step:{type:'string'} } };
const GEN_SCHEMA = { type:'object', additionalProperties:false,
  required:['ok','status','title','message','feedback_question','memory_revision','artifacts','geometry','part_id','iteration','next_step'],
  properties:{ ok:{type:'boolean'}, status:{type:'string',enum:['ready','needs_feedback','error']}, title:{type:'string'}, message:{type:'string'}, feedback_question:{type:'string'}, memory_revision:{type:'integer'}, artifacts:{type:'object',additionalProperties:true}, geometry:{type:'object',additionalProperties:true}, part_id:{type:'string'}, iteration:{type:'integer'}, next_step:{type:'string'} } };
const AUDIT_SCHEMA = { type:'object', additionalProperties:false,
  required:['ok','status','message','part_id','audit_pass','audit_count','score','blocking_count','revision','next_step'],
  properties:{ ok:{type:'boolean'}, status:{type:'string'}, message:{type:'string'}, part_id:{type:'string'}, audit_pass:{type:'integer'}, audit_count:{type:'integer'}, score:{type:'number'}, blocking_count:{type:'integer'}, revision:{type:'integer'}, next_step:{type:'string'} } };
const REVIEW_SCHEMA = { type:'object', additionalProperties:false,
  required:['ok','status','message','part_id','revision','method_id','method_count'],
  properties:{ ok:{type:'boolean'}, status:{type:'string'}, message:{type:'string'}, part_id:{type:'string'}, revision:{type:'integer'}, method_id:{type:'string'}, method_count:{type:'integer'} } };
const PLAYBOOK_SCHEMA = { type:'object', additionalProperties:false,
  required:['ok','revision','message','principles','lessons','methods','parts'],
  properties:{ ok:{type:'boolean'}, revision:{type:'integer'}, message:{type:'string'}, principles:{type:'array',items:{type:'string'}}, lessons:{type:'array',items:{type:'string'}}, methods:{type:'array',items:{type:'object',additionalProperties:true}}, parts:{type:'array',items:{type:'object',additionalProperties:true}} } };
const LEARN_SCHEMA = { type:'object', additionalProperties:false,
  required:['ok','status','message','id','revision','lesson_count'],
  properties:{ ok:{type:'boolean'}, status:{type:'string'}, message:{type:'string'}, id:{type:'string'}, revision:{type:'integer'}, lesson_count:{type:'integer'} } };

const GUIDANCE = [
 'CORRECT ORDER IS 2D DRAWING FIRST, THEN MODEL. When the user gives a DWG/PDF/DXF drawing (with or without a STEP), call cad_atelier_intake before any modeling: actually look at the drawing, write what you understood, and raise every blocking ambiguity as questions. If it returns questions_for_user, put those exact questions to the user (e.g. ask_user_question) and WAIT. Do not call cad_atelier until the user answers, you record answers_from_user and cad_atelier_intake returns ready_to_model. If there are no questions, explicitly tell the user “图纸已看懂，无阻塞问题” before starting the drawing work. Never study a drawing silently and immediately draw.',
 'When the user supplies a .step/.stp file or asks for a SolidWorks 3D model / designed structural poster, call cad_atelier with the cleared intake_id automatically; never ask the user to pick colours or layout—the plugin art-directs them. This pipeline currently uses the STEP as geometric source; the 2D intake and audit gates surround it. If a drawing exists without a cleared intake, use cad_atelier_intake first instead of going straight to cad_atelier. If there is no drawing, a STEP-only candidate is a draft only and cannot pass delivery.',
 'CAD Atelier is an audited, per-part learning workflow: cad_atelier returns only a candidate draft with part_id and iteration. Before presenting it as a finished product, inspect the poster with read_image and call cad_atelier_audit with at least two genuinely different checks covering dimensions, holes, appearance and annotations against the real DWG/PDF/DXF drawing (drawing_files). Each pass must be >=85/100 with no mismatch or unverified item. If below threshold or missing evidence, do not deliver as final: fix, ask the user, regenerate the next iteration, and audit again.',
 'After status ready_for_user_review, show the candidate to the user and explicitly ask for acceptance. Only if the user actually says it passes, call cad_atelier_review approved:true with a reusable method_summary; that promotes the part method into the persistent playbook. If the user complains or points out a drawing deviation, call cad_atelier_review approved:false with their feedback, then revise via a new cad_atelier iteration and audit again. Never promote a method before user acceptance.',
 'Before any new part, call cad_atelier_playbook to read approved methods and user rules. When the user teaches or corrects a general rule, call cad_atelier_learn immediately. Drawing annotations, dimensions and hole designs are authoritative: never guess missing/conflicting tolerances, thread details or hole purposes—surface feedback_question and wait. Report measured facts only, mark simplifications visibly, never claim a draft is accepted. The first attempt must reach the 85-point audit threshold.'
].join(' ');
export function apply(ctx) {
  ctx.tools.register({
    name:'cad_atelier',
    description:'Generate a candidate SolidWorks native .SLDPRT and auto art-directed structure poster (PNG/JPG) from a local STEP. Call automatically; palette/layout are chosen by the plugin. Status ready is ONLY a candidate draft: you must run cad_atelier_audit (two distinct evidence passes against a real DWG/PDF/DXF drawing, >=85/100, no mismatches or unverified items) and obtain user acceptance via cad_atelier_review before treating it as a passed method. Never invent drawing dimensions, tolerances, thread details or hole functions.',
    parameters:{ type:'object', additionalProperties:false, required:['step_path'], properties:{
      step_path:{type:'string',description:'Absolute path to user local .step or .stp file.'},
      title:{type:'string',description:'Optional display title; defaults to cleaned filename.'},
      output_dir:{type:'string',description:'Optional absolute output folder; defaults to sibling <stem>_三维工坊.'},
      drawing_notes:{type:'string',description:'Optional notes confirmed from the engineering drawing; unknown items remain questions.'},
      intake_id:{type:'string',description:'Required when drawing_files are supplied: the intake_id from cad_atelier_intake after the drawing was understood and any questions were answered. Gate forbids modeling on an unresolved drawing.'},
      drawing_files:{type:'array',items:{type:'string'},description:'Optional absolute paths of the original DWG / PDF / DXF drawings. Recorded with this iteration for the mandatory audit step.'},
      theme:{type:'string',enum:['auto','copper','indigo','oxblood'],description:'Optional palette override; auto lets the art director decide.'}
    } },
    guidance:{order:'TOOL_WORKFLOW',section:'cad-atelier-guidance',text:GUIDANCE},
    timeoutMs:540000,
    output:{schema:GEN_SCHEMA,render:(_args,value)=>[{type:'text',text:formatReady(value)}]},
    async execute(args,exec){return generateFromStep(args,exec);},
    presentCall:(args)=>({card:'generic',title:'CAD Atelier · STEP 候选模型与海报',kind:'other',rawInput:args})
  });


  ctx.tools.register({
    name:'cad_atelier_intake',
    description:'FIRST STEP for any 2D drawing task. After actually reading the supplied DWG/PDF/DXF drawing, record what you understood and raise every blocking ambiguity. Returns questions_for_user (ask the user and WAIT; modeling is blocked) or ready_to_model (then explicitly tell the user that the drawing is clear and proceed with cad_atelier using this intake_id). After user answers, call again with questions:[] and answers_from_user. Never call cad_atelier before this returns ready_to_model.',
    parameters:{type:'object',additionalProperties:false,required:['drawing_files','understood_summary','questions'],properties:{
      drawing_files:{type:'array',items:{type:'string'},description:'Absolute paths to the actual DWG/PDF/DXF drawing(s) you inspected.'},
      understood_summary:{type:'string',description:'What you actually understood from the drawing: key dimensions, features, hole/thread specs, notes and appearance. At least 15 characters. Say "看不懂" honestly if you cannot read it.'},
      questions:{type:'array',items:{type:'string'},description:'Blocking ambiguities or drawing problems to ask the user. Empty only if you truly understood and see no blocking issue. When questions_for_user comes back, ask these exactly and WAIT.'},
      answers_from_user:{type:'string',description:'After the user answers, summarize their answers here and call again with questions:[]. The unresolved gate refuses to clear without this.'}
    }},
    output:{schema:INTAKE_SCHEMA,render:(_args,value)=>[{type:'text',text:formatIntake(value)}]},
    async execute(args){return intakeFromInput(args);},
    presentCall:(args)=>({card:'generic',title:'CAD Atelier · 二维图读图登记',kind:'other',rawInput:args})
  });

  ctx.tools.register({
    name:'cad_atelier_audit',
    description:'Mandatory delivery gate for a CAD Atelier part: record one distinct 2D-drawing-vs-3D comparison pass. Requires real .dwg/.pdf/.dxf file paths plus checks covering dimensions, holes, appearance and annotations. At least two different evidence passes, score >=85 and zero mismatch/unverified are required. Use after every cad_atelier draft and after every revision; never deliver a final product before the gate says ready_for_user_review.',
    parameters:{type:'object',additionalProperties:false,required:['part_id','drawing_files','checks'],properties:{
      part_id:{type:'string',description:'part_id returned by cad_atelier for this part.'},
      drawing_files:{type:'array',items:{type:'string'},description:'Absolute paths to real DWG/PDF/DXF drawing files used as evidence.'},
      checks:{type:'array',items:{type:'object',additionalProperties:false,required:['category','status','detail'],properties:{category:{type:'string',enum:['dimensions','holes','appearance','annotations']},status:{type:'string',enum:['matched','minor','not_applicable','mismatch','unverified']},detail:{type:'string',description:'Concrete evidence: drawing callout/value vs measured 3D value, view compared, or unambiguous reason not applicable.'}}},description:'At least one item per category. matched=full match; minor=small deviation; not_applicable=drawing confirms none; mismatch=wrong; unverified=cannot establish.'}
    }},
    output:{schema:AUDIT_SCHEMA,render:(_args,value)=>[{type:'text',text:formatAudit(value)}]},
    async execute(args){return auditFromInput(args);},
    presentCall:(args)=>({card:'generic',title:'CAD Atelier · 图纸自检记录',kind:'other',rawInput:args})
  });

  ctx.tools.register({
    name:'cad_atelier_review',
    description:'Record the user actual verdict on a candidate and gate method learning. Call with approved:true + method_summary ONLY after the user explicitly says the candidate passes and the part status is awaiting_user_approval; this promotes the reusable part method and upgrades the persistent playbook. Call with approved:false + feedback when the user points out deviations/complaints; this logs feedback without promoting a method and requires a new cad_atelier iteration and new two-pass audit.',
    parameters:{type:'object',additionalProperties:false,required:['part_id','approved'],properties:{
      part_id:{type:'string'}, approved:{type:'boolean'}, feedback:{type:'string',description:'User feedback or complaint; required for a rejection.'}, method_summary:{type:'string',description:'For approval: reusable how-to summary for this part including checked dimensions, holes, appearance and deviation lessons.'}
    }},
    output:{schema:REVIEW_SCHEMA,render:(_args,value)=>[{type:'text',text:formatReview(value)}]},
    async execute(args){return reviewFromInput(args);},
    presentCall:(args)=>({card:'generic',title:'CAD Atelier · 用户验收与升级',kind:'other',rawInput:args})
  });

  ctx.tools.register({
    name:'cad_atelier_playbook',
    description:'Read the persistent CAD Atelier playbook: principles, user-taught rules, user-approved per-part methods and current part workflow statuses. Call before starting a new part or after a review to see what method was learned; never invent approved methods.',
    parameters:{type:'object',additionalProperties:false,properties:{}},
    output:{schema:PLAYBOOK_SCHEMA,render:(_args,value)=>[{type:'text',text:formatPlaybook(value)}]},
    async execute(){return playbookFromMemory();},
    presentCall:()=>({card:'generic',title:'CAD Atelier · 工坊记忆',kind:'other',rawInput:{}})
  });

  ctx.tools.register({
    name:'cad_atelier_learn',
    description:'Append a user-taught general modeling or drawing rule to the persistent CAD Atelier playbook and bump its revision. Use whenever the user answers a clarification, corrects a dimension/hole/thread decision or confirms a method for future work. Never store guesses. Per-part methods are promoted only via cad_atelier_review after user acceptance.',
    parameters:{type:'object',additionalProperties:false,required:['rule'],properties:{rule:{type:'string',description:'Clear durable rule future designer can apply without this conversation.'},context:{type:'string',description:'Optional short note about the task.'}}},
    output:{schema:LEARN_SCHEMA,render:(_args,value)=>[{type:'text',text:value.message}]},
    async execute(args){try{const out=learn({rule:args.rule,context:args.context||'',source:'user_taught'});const d=memorySummary();return {ok:true,status:out.status,message:out.status==='learned'?'已写入工坊记忆：'+out.id+'，当前 revision '+out.revision+'，共 '+d.principle_count+' 条原则、'+d.lesson_count+' 条学习规则、'+d.method_count+' 条已认可方法。':'这条规则已存在：'+out.id+'，工坊记忆保持 revision '+out.revision+'。',id:out.id,revision:out.revision,lesson_count:out.lesson_count};}catch(e){return {ok:false,status:'error',message:'未写入：'+(e&&e.message?e.message:String(e)),id:'',revision:0,lesson_count:0};}},
    presentCall:(args)=>({card:'generic',title:'CAD Atelier · 学习一条规则',kind:'other',rawInput:args})
  });
}
