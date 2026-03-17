import { useState, useEffect, useCallback, useRef } from 'react'
import { api } from './api.js'
import jsPDF from 'jspdf'
import 'jspdf-autotable'

// ── CONSTANTS ────────────────────────────────────────
const PHASES = [
  { id: 'initiation',  label: 'Initiation',  icon: '◈', color: '#6C8EBF' },
  { id: 'planning',    label: 'Planning',    icon: '◉', color: '#7FB069' },
  { id: 'execution',   label: 'Execution',   icon: '◆', color: '#E8A838' },
  { id: 'maintenance', label: 'Maintenance', icon: '◐', color: '#9B72CF' },
  { id: 'closure',     label: 'Closure',     icon: '◍', color: '#E07461' },
]

const PHASE_DOCS = {
  initiation:  [{ id:'charter',label:'Project Charter',type:'form'},{id:'sow',label:'Statement of Work',type:'form'},{id:'stakeholder',label:'Stakeholder Register',type:'table'},{id:'brd',label:'Business Requirements',type:'form'}],
  planning:    [{ id:'project-plan',label:'Project Plan',type:'form'},{id:'resource-plan',label:'Resource Plan',type:'table'},{id:'comm-plan',label:'Communication Plan',type:'form'},{id:'risk-register',label:'Risk Register',type:'table'},{id:'raid-log',label:'RAID Log',type:'table'},{id:'schedule',label:'Project Schedule',type:'table'}],
  execution:   [{ id:'status-report',label:'Status Report',type:'form'},{id:'change-request',label:'Change Requests',type:'table'},{id:'issue-log',label:'Issue Log',type:'table'},{id:'asset-audit',label:'Asset Audit',type:'asset'},{id:'uat',label:'UAT Management',type:'uat'}],
  maintenance: [{ id:'maint-plan',label:'Maintenance Plan',type:'form'},{id:'support-doc',label:'Support Documentation',type:'form'},{id:'incident-log',label:'Incident Log',type:'table'}],
  closure:     [{ id:'closure-report',label:'Closure Report',type:'form'},{id:'lessons',label:'Lessons Learned',type:'table'},{id:'sign-off',label:'Client Sign-off',type:'form'}],
}

const TABLE_SCHEMAS = {
  'risk-register':  { columns:['Risk ID','Description','Impact','Probability','Score','Mitigation','Owner','Status'], keys:['riskId','description','impact','probability','score','mitigation','owner','status'], defaults:{riskId:'R-001',description:'',impact:'Medium',probability:'Medium',score:'',mitigation:'',owner:'',status:'Open'}, selects:{impact:['Low','Medium','High','Critical'],probability:['Low','Medium','High'],status:['Open','In Progress','Closed']}, badgeCols:['status','impact'] },
  'raid-log':       { columns:['ID','Type','Description','Owner','Action Plan','Status'], keys:['id','type','description','owner','actionPlan','status'], defaults:{id:'RAID-001',type:'Risk',description:'',owner:'',actionPlan:'',status:'Open'}, selects:{type:['Risk','Assumption','Issue','Dependency'],status:['Open','In Progress','Closed']}, badgeCols:['status','type'] },
  'stakeholder':    { columns:['Name','Role','Organization','Interest','Influence','Engagement'], keys:['name','role','organization','interest','influence','engagement'], defaults:{name:'',role:'',organization:'',interest:'High',influence:'High',engagement:'Supporter'}, selects:{interest:['Low','Medium','High'],influence:['Low','Medium','High'],engagement:['Supporter','Neutral','Resistor']}, badgeCols:['interest','engagement'] },
  'issue-log':      { columns:['Issue ID','Description','Priority','Raised By','Date','Resolution','Status'], keys:['issueId','description','priority','raisedBy','date','resolution','status'], defaults:{issueId:'IS-001',description:'',priority:'Medium',raisedBy:'',date:'',resolution:'',status:'Open'}, selects:{priority:['Low','Medium','High','Critical'],status:['Open','In Progress','Resolved']}, badgeCols:['status','priority'] },
  'change-request': { columns:['CR ID','Description','Requestor','Impact','Priority','Approval','Status'], keys:['crId','description','requestor','impact','priority','approval','status'], defaults:{crId:'CR-001',description:'',requestor:'',impact:'',priority:'Medium',approval:'Pending',status:'Open'}, selects:{priority:['Low','Medium','High'],approval:['Pending','Approved','Rejected'],status:['Open','In Progress','Closed']}, badgeCols:['status','approval'] },
  'resource-plan':  { columns:['Name','Role','Allocation %','Start','End','Skills','Status'], keys:['name','role','allocation','startDate','endDate','skills','status'], defaults:{name:'',role:'',allocation:'100',startDate:'',endDate:'',skills:'',status:'Active'}, selects:{status:['Active','Planned','Released']}, badgeCols:['status'] },
  'schedule':       { columns:['Task ID','Task Name','Phase','Start','End','Owner','Progress %','Status'], keys:['taskId','taskName','phase','start','end','owner','progress','status'], defaults:{taskId:'T-001',taskName:'',phase:'Planning',start:'',end:'',owner:'',progress:'0',status:'Not Started'}, selects:{phase:['Initiation','Planning','Execution','Maintenance','Closure'],status:['Not Started','In Progress','Complete','Blocked']}, badgeCols:['status'] },
  'incident-log':   { columns:['ID','Title','Severity','Reported By','Date','Resolution','Status'], keys:['id','title','severity','reportedBy','date','resolution','status'], defaults:{id:'INC-001',title:'',severity:'Medium',reportedBy:'',date:'',resolution:'',status:'Open'}, selects:{severity:['Low','Medium','High','Critical'],status:['Open','Investigating','Resolved']}, badgeCols:['status','severity'] },
  'lessons':        { columns:['ID','Category','Description','Impact','Recommendation','Owner'], keys:['id','category','description','impact','recommendation','owner'], defaults:{id:'LL-001',category:'Process',description:'',impact:'',recommendation:'',owner:''}, selects:{category:['Process','Technical','Communication','Resource','Risk']}, badgeCols:[] },
}

const FORM_SCHEMAS = {
  charter:         { title:'Project Charter',       sections:[{title:'Overview',fields:[{key:'projectName',label:'Project Name',type:'text'},{key:'projectCode',label:'Project Code',type:'text'},{key:'sponsor',label:'Sponsor',type:'text'},{key:'manager',label:'PM',type:'text'},{key:'startDate',label:'Start',type:'date'},{key:'endDate',label:'End',type:'date'}]},{title:'Purpose',fields:[{key:'objective',label:'Objective',type:'textarea'},{key:'scope',label:'Scope',type:'textarea'},{key:'outOfScope',label:'Out of Scope',type:'textarea'}]},{title:'Deliverables',fields:[{key:'deliverables',label:'Deliverables',type:'textarea'},{key:'budget',label:'Budget',type:'text'},{key:'approvalAuthority',label:'Approval Authority',type:'text'},{key:'constraints',label:'Constraints',type:'textarea'}]}] },
  sow:             { title:'Statement of Work',     sections:[{title:'Scope',fields:[{key:'description',label:'Work Description',type:'textarea'},{key:'deliverables',label:'Deliverables',type:'textarea'},{key:'timeline',label:'Timeline',type:'textarea'}]},{title:'Terms',fields:[{key:'payment',label:'Payment Terms',type:'textarea'},{key:'acceptance',label:'Acceptance Criteria',type:'textarea'},{key:'signatory',label:'Signatory',type:'text'}]}] },
  brd:             { title:'Business Requirements', sections:[{title:'Context',fields:[{key:'businessNeed',label:'Business Need',type:'textarea'},{key:'currentState',label:'Current State',type:'textarea'},{key:'futureState',label:'Future State',type:'textarea'}]},{title:'Requirements',fields:[{key:'functional',label:'Functional',type:'textarea'},{key:'nonFunctional',label:'Non-Functional',type:'textarea'},{key:'constraints',label:'Constraints',type:'textarea'}]}] },
  'project-plan':  { title:'Project Plan',          sections:[{title:'Overview',fields:[{key:'approach',label:'Approach',type:'textarea'},{key:'methodology',label:'Methodology',type:'text'},{key:'phases',label:'Phases',type:'textarea'}]},{title:'Resources',fields:[{key:'teamStructure',label:'Team Structure',type:'textarea'},{key:'budget',label:'Budget',type:'textarea'},{key:'tools',label:'Tools',type:'textarea'}]}] },
  'comm-plan':     { title:'Communication Plan',    sections:[{title:'Strategy',fields:[{key:'strategy',label:'Strategy',type:'textarea'},{key:'frequency',label:'Frequency',type:'text'},{key:'channels',label:'Channels',type:'textarea'}]},{title:'Reporting',fields:[{key:'statusReports',label:'Status Reports',type:'textarea'},{key:'escalation',label:'Escalation',type:'textarea'},{key:'distribution',label:'Distribution',type:'textarea'}]}] },
  'status-report': { title:'Status Report',         sections:[{title:'Summary',fields:[{key:'period',label:'Reporting Period',type:'text'},{key:'overallStatus',label:'Status',type:'select',options:['Green','Amber','Red']},{key:'summary',label:'Summary',type:'textarea'}]},{title:'Details',fields:[{key:'accomplishments',label:'Accomplishments',type:'textarea'},{key:'planned',label:'Planned Next',type:'textarea'},{key:'issues',label:'Issues',type:'textarea'},{key:'decisions',label:'Decisions Required',type:'textarea'}]}] },
  'maint-plan':    { title:'Maintenance Plan',      sections:[{title:'Scope',fields:[{key:'scope',label:'Scope',type:'textarea'},{key:'schedule',label:'Schedule',type:'textarea'},{key:'team',label:'Team',type:'textarea'}]},{title:'Procedures',fields:[{key:'procedures',label:'Procedures',type:'textarea'},{key:'escalation',label:'Escalation',type:'textarea'},{key:'sla',label:'SLA Targets',type:'textarea'}]}] },
  'support-doc':   { title:'Support Documentation', sections:[{title:'System',fields:[{key:'overview',label:'Overview',type:'textarea'},{key:'architecture',label:'Architecture',type:'textarea'},{key:'dependencies',label:'Dependencies',type:'textarea'}]},{title:'Support',fields:[{key:'contacts',label:'Contacts',type:'textarea'},{key:'procedures',label:'Procedures',type:'textarea'},{key:'knowledgeBase',label:'Knowledge Base',type:'textarea'}]}] },
  'closure-report':{ title:'Closure Report',        sections:[{title:'Summary',fields:[{key:'summary',label:'Summary',type:'textarea'},{key:'objectives',label:'Objectives',type:'textarea'},{key:'deliverables',label:'Deliverables',type:'textarea'}]},{title:'Performance',fields:[{key:'schedule',label:'Schedule',type:'textarea'},{key:'budget',label:'Budget',type:'textarea'},{key:'quality',label:'Quality',type:'textarea'},{key:'recommendation',label:'Recommendations',type:'textarea'}]}] },
  'sign-off':      { title:'Client Sign-off',       sections:[{title:'Acceptance',fields:[{key:'acceptance',label:'Acceptance Statement',type:'textarea'},{key:'completedWork',label:'Completed Work',type:'textarea'},{key:'outstandingItems',label:'Outstanding Items',type:'textarea'}]},{title:'Signatures',fields:[{key:'clientName',label:'Client Name',type:'text'},{key:'clientTitle',label:'Title',type:'text'},{key:'signDate',label:'Date',type:'date'},{key:'pmName',label:'PM Name',type:'text'}]}] },
}

// ── BADGE ─────────────────────────────────────────────
function Badge({ val }) {
  const map = { Open:'amber','In Progress':'blue',Closed:'green',Resolved:'green',High:'red',Critical:'red',Medium:'amber',Low:'blue',Approved:'green',Pending:'purple',Rejected:'red',Active:'blue',Complete:'green','Not Started':'grey',Blocked:'red',Passed:'green',Failed:'red',Risk:'red',Assumption:'blue',Issue:'amber',Dependency:'purple',Supporter:'green',Neutral:'grey',Resistor:'red',Green:'green',Amber:'amber',Red:'red' }
  const c = map[val] || 'grey'
  const styles = { green:'#0A1A0C,#7FB069,#7FB06944', amber:'#1A1008,#E8A838,#E8A83844', red:'#1A0808,#E07461,#E0746144', blue:'#0A1528,#6C8EBF,#6C8EBF44', purple:'#160E28,#9B72CF,#9B72CF44', grey:'#12121E,#5A5A7A,#2A2A3E' }
  const [bg, color, border] = styles[c].split(',')
  return <span style={{ background:bg, color, border:`1px solid ${border}`, padding:'2px 8px', borderRadius:4, fontSize:11, fontWeight:500, whiteSpace:'nowrap', display:'inline-block' }}>{val}</span>
}

// ── NOTIFICATION ──────────────────────────────────────
let notifTimeout
function useNotif() {
  const [notif, setNotif] = useState(null)
  const show = (msg, err=false) => {
    setNotif({ msg, err })
    clearTimeout(notifTimeout)
    notifTimeout = setTimeout(() => setNotif(null), 3000)
  }
  return [notif, show]
}

// ── SPINNER ───────────────────────────────────────────
function Spinner() {
  return <div style={{ width:16, height:16, border:'2px solid #2A2A3E', borderTopColor:'#6C8EBF', borderRadius:'50%', animation:'spin .6s linear infinite', display:'inline-block' }} />
}

// ── MODAL ─────────────────────────────────────────────
function Modal({ children, onClose }) {
  return (
    <div onClick={e => e.target===e.currentTarget&&onClose()} style={{ position:'fixed',inset:0,background:'#00000088',display:'flex',alignItems:'center',justifyContent:'center',zIndex:150,backdropFilter:'blur(3px)' }}>
      <div style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:14,padding:28,minWidth:420,maxWidth:600,width:'90%',maxHeight:'85vh',overflowY:'auto' }}>
        {children}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════
// LOGIN PAGE
// ═══════════════════════════════════════════════════════
function LoginPage({ onLogin }) {
  const [tab, setTab] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState('pm')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const doLogin = async () => {
    if (!email || !password) { setError('Please fill in all fields'); return }
    setLoading(true); setError('')
    try {
      const res = await api.login(email, password)
      localStorage.setItem('pd_token', res.token)
      localStorage.setItem('pd_user', JSON.stringify(res.user))
      onLogin(res.user)
    } catch(e) { setError(e.message) } finally { setLoading(false) }
  }

  const doRegister = async () => {
    if (!name || !email || password.length < 8) { setError('All fields required, password min 8 chars'); return }
    setLoading(true); setError('')
    try {
      const res = await api.register({ name, email, password, role })
      localStorage.setItem('pd_token', res.token)
      localStorage.setItem('pd_user', JSON.stringify(res.user))
      onLogin(res.user)
    } catch(e) { setError(e.message) } finally { setLoading(false) }
  }

  const quickLogin = (e, p) => { setEmail(e); setPassword(p); setTab('login') }

  const ipt = { width:'100%', background:'#0D0D16', border:'1px solid #1E1E2E', borderRadius:8, color:'#E8E8F8', padding:'10px 12px', outline:'none', marginBottom:14, fontSize:14 }

  return (
    <div style={{ minHeight:'100vh', display:'flex', alignItems:'center', justifyContent:'center', background:'#08080F' }}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      <div style={{ background:'#12121E', border:'1px solid #1E1E2E', borderRadius:16, padding:40, width:380 }}>
        <div style={{ textAlign:'center', marginBottom:24 }}>
          <div style={{ width:44,height:44,background:'linear-gradient(135deg,#6C8EBF,#9B72CF)',borderRadius:12,display:'inline-flex',alignItems:'center',justifyContent:'center',color:'#fff',fontWeight:700,fontSize:20,marginBottom:12 }}>P</div>
          <div style={{ fontFamily:'DM Serif Display,Georgia,serif', fontSize:26 }}>ProjectDocs</div>
          <div style={{ color:'#5A5A7A', fontSize:13, marginTop:4 }}>Project Management Platform</div>
        </div>

        <div style={{ display:'flex', background:'#0D0D16', borderRadius:8, marginBottom:24, overflow:'hidden' }}>
          {['login','register'].map(t => (
            <button key={t} onClick={() => setTab(t)} style={{ flex:1, padding:'8px', border:'none', background:tab===t?'#12121E':'transparent', color:tab===t?'#E8E8F8':'#5A5A7A', fontWeight:tab===t?500:400, cursor:'pointer', fontSize:13 }}>
              {t==='login'?'Sign In':'Register'}
            </button>
          ))}
        </div>

        {error && <div style={{ background:'#1A0808', border:'1px solid #E0746144', borderRadius:8, color:'#E07461', padding:'10px 14px', marginBottom:14, fontSize:13 }}>{error}</div>}

        {tab === 'login' ? (
          <>
            <input style={ipt} placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} type="email"/>
            <input style={ipt} placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)} type="password" onKeyDown={e=>e.key==='Enter'&&doLogin()}/>
            <button onClick={doLogin} disabled={loading} style={{ width:'100%', background:'linear-gradient(135deg,#6C8EBF,#9B72CF)', border:'none', borderRadius:8, color:'#fff', padding:'11px', fontWeight:500, fontSize:14, cursor:'pointer' }}>
              {loading ? <Spinner/> : 'Sign In'}
            </button>
          </>
        ) : (
          <>
            <input style={ipt} placeholder="Full Name" value={name} onChange={e=>setName(e.target.value)}/>
            <input style={ipt} placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} type="email"/>
            <input style={ipt} placeholder="Password (min 8 chars)" value={password} onChange={e=>setPassword(e.target.value)} type="password"/>
            <select style={{...ipt, marginBottom:20}} value={role} onChange={e=>setRole(e.target.value)}>
              <option value="pm">Project Manager</option>
              <option value="client">Client</option>
              <option value="admin">Admin</option>
            </select>
            <button onClick={doRegister} disabled={loading} style={{ width:'100%', background:'linear-gradient(135deg,#6C8EBF,#9B72CF)', border:'none', borderRadius:8, color:'#fff', padding:'11px', fontWeight:500, cursor:'pointer' }}>
              {loading ? <Spinner/> : 'Create Account'}
            </button>
          </>
        )}

        <div style={{ marginTop:20, borderTop:'1px solid #1E1E2E', paddingTop:16 }}>
          <div style={{ fontSize:11, textTransform:'uppercase', letterSpacing:'.08em', color:'#5A5A7A', marginBottom:10 }}>Quick Demo Access</div>
          {[['admin@projectdocs.com','Admin@1234','🛡️ Admin','Full access'],['pm@projectdocs.com','PM@1234','👩‍💻 Project Manager','Create & manage projects'],['client@projectdocs.com','Client@1234','🤝 Client','UAT responses']].map(([e,p,n,d])=>(
            <button key={e} onClick={()=>quickLogin(e,p)} style={{ width:'100%', textAlign:'left', background:'#0D0D16', border:'1px solid #1E1E2E', borderRadius:8, padding:'10px 12px', marginBottom:6, cursor:'pointer' }}>
              <div style={{ fontSize:12, fontWeight:600, color:'#E8E8F8' }}>{n}</div>
              <div style={{ fontSize:11, color:'#5A5A7A', marginTop:2 }}>{e} · {d}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════
// MAIN APP
// ═══════════════════════════════════════════════════════
export default function App() {
  const [user, setUser] = useState(() => {
    const s = localStorage.getItem('pd_user')
    return s ? JSON.parse(s) : null
  })
  const [view, setView] = useState('dashboard')
  const [project, setProject] = useState(null)
  const [phase, setPhase] = useState('initiation')
  const [doc, setDoc] = useState(null)
  const [savedKeys, setSavedKeys] = useState(new Set())
  const [notif, showNotif] = useNotif()

  const logout = () => {
    localStorage.removeItem('pd_token')
    localStorage.removeItem('pd_user')
    setUser(null)
  }

  const openProject = async (p) => {
    setProject(p); setPhase(p.phase||'initiation'); setDoc(null); setView('project')
    // Load saved doc keys
    try {
      const docs = await api.getDocs(p.id)
      const rows = await api.getRows(p.id, phase, 'risk-register').catch(()=>[])
      const keys = new Set(docs.map(d=>`${d.phase}-${d.doc_id}`))
      setSavedKeys(keys)
    } catch(e) {}
  }

  const markSaved = (key) => setSavedKeys(prev => new Set([...prev, key]))

  if (!user) return <LoginPage onLogin={u => { setUser(u); setView('dashboard') }} />

  return (
    <div style={{ display:'flex', flexDirection:'column', height:'100vh', overflow:'hidden', background:'#08080F' }}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}} .hover-border:hover{border-color:#2A2A3E!important;cursor:pointer;}`}</style>

      {/* TOPBAR */}
      <div style={{ height:52, background:'#0D0D16', borderBottom:'1px solid #1E1E2E', display:'flex', alignItems:'center', justifyContent:'space-between', padding:'0 20px', flexShrink:0, zIndex:100 }}>
        <div style={{ display:'flex', alignItems:'center', gap:8 }}>
          <div style={{ width:28,height:28,background:'linear-gradient(135deg,#6C8EBF,#9B72CF)',borderRadius:7,display:'flex',alignItems:'center',justifyContent:'center',color:'#fff',fontWeight:700,fontSize:13 }}>P</div>
          <span style={{ fontFamily:'DM Serif Display,Georgia,serif', fontSize:18, letterSpacing:'-.02em' }}>ProjectDocs</span>
          {project && <span style={{ color:'#3A3A5A', fontSize:13, marginLeft:8 }}>› {project.name}</span>}
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
          <div style={{ display:'flex',alignItems:'center',gap:7,background:'#12121E',border:'1px solid #1E1E2E',borderRadius:20,padding:'5px 12px 5px 6px',fontSize:12,color:'#9898B8' }}>
            <div style={{ width:22,height:22,borderRadius:'50%',background:'linear-gradient(135deg,#6C8EBF,#9B72CF)',display:'flex',alignItems:'center',justifyContent:'center',color:'#fff',fontSize:10,fontWeight:700 }}>{user.name[0]}</div>
            {user.name} <span style={{ color:'#3A3A5A' }}>· {user.role}</span>
          </div>
          <button onClick={logout} style={{ background:'none',border:'1px solid #2A2A3E',borderRadius:7,color:'#5A5A7A',padding:'5px 12px',fontSize:12 }}>Sign Out</button>
        </div>
      </div>

      <div style={{ display:'flex', flex:1, overflow:'hidden' }}>
        {/* SIDEBAR */}
        <aside style={{ width:210, background:'#0D0D16', borderRight:'1px solid #1E1E2E', overflowY:'auto', flexShrink:0 }}>
          {view==='dashboard' || !project ? (
            <div style={{ padding:14 }}>
              <div style={{ fontSize:10, textTransform:'uppercase', letterSpacing:'.1em', color:'#5A5A7A', marginBottom:10 }}>Menu</div>
              <SideBtn active icon="⊞" label="Dashboard" onClick={()=>{setView('dashboard');setProject(null)}} color="#6C8EBF"/>
              {user.role!=='client' && <SideBtn icon="+" label="New Project" onClick={()=>setView('new-project')} color="#6C8EBF"/>}
            </div>
          ) : (
            <div>
              <button onClick={()=>{setView('dashboard');setProject(null);setDoc(null)}} style={{ background:'none',border:'none',color:'#5A5A7A',fontSize:11,padding:'10px 14px 4px',cursor:'pointer',display:'flex',alignItems:'center',gap:4 }}>← All Projects</button>
              <div style={{ padding:'8px 14px 12px' }}>
                <div style={{ fontSize:13,fontWeight:600,color:'#E8E8F8',marginBottom:2,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap' }}>{project.name}</div>
                <div style={{ fontSize:11,color:'#5A5A7A' }}>{project.client}</div>
              </div>
              <div style={{ padding:'0 6px 6px' }}>
                {PHASES.map(ph => {
                  const pDocs = PHASE_DOCS[ph.id]||[]
                  const saved = pDocs.filter(d=>savedKeys.has(`${ph.id}-${d.id}`)).length
                  const isActive = phase===ph.id
                  return (
                    <div key={ph.id}>
                      <button onClick={()=>{setPhase(ph.id);setDoc(null);setView('project')}}
                        style={{ width:'100%',textAlign:'left',background:isActive?`${ph.color}18`:'transparent',border:`1px solid ${isActive?ph.color+'33':'transparent'}`,borderRadius:7,color:isActive?ph.color:'#5A5A7A',padding:'8px 10px',display:'flex',alignItems:'center',gap:8,fontSize:13,marginBottom:2,cursor:'pointer' }}>
                        <span>{ph.icon}</span> {ph.label}
                        {saved>0 && <span style={{ marginLeft:'auto',fontSize:10,background:`${ph.color}22`,color:ph.color,padding:'1px 6px',borderRadius:8 }}>{saved}/{pDocs.length}</span>}
                      </button>
                      {isActive && pDocs.map(d => {
                        const isDoc = doc?.id===d.id
                        const isSaved = savedKeys.has(`${ph.id}-${d.id}`)
                        return (
                          <button key={d.id} onClick={()=>{setDoc(d);setView('doc')}}
                            style={{ width:'calc(100% - 16px)',margin:'1px 8px',textAlign:'left',background:isDoc?'#16162A':'transparent',border:'none',borderLeft:`2px solid ${isDoc?ph.color:'transparent'}`,borderRadius:6,color:isDoc?'#E8E8F8':isSaved?'#9898B8':'#5A5A7A',padding:'6px 10px',fontSize:12,cursor:'pointer',display:'flex',alignItems:'center',gap:6 }}>
                            <span style={{ opacity:.5 }}>{{'form':'≡','table':'⊞','asset':'⊙','uat':'◎'}[d.type]}</span>
                            {d.label}
                            {isSaved && <span style={{ marginLeft:'auto',width:5,height:5,borderRadius:'50%',background:'#7FB069',flexShrink:0 }}/>}
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </aside>

        {/* CONTENT */}
        <main style={{ flex:1, overflowY:'auto', background:'#08080F' }}>
          <div style={{ padding:28, maxWidth:1100, margin:'0 auto' }}>
            {view==='dashboard' && <Dashboard user={user} onOpenProject={openProject} showNotif={showNotif}/>}
            {view==='new-project' && <NewProject user={user} onSaved={p=>{openProject(p);showNotif('Project created!')}} onCancel={()=>setView('dashboard')} showNotif={showNotif}/>}
            {view==='project' && project && <PhaseOverview project={project} phase={phase} savedKeys={savedKeys} onSelectDoc={d=>{setDoc(d);setView('doc')}}/>}
            {view==='doc' && doc && project && (
              doc.type==='form' ? <FormEditor key={`${phase}-${doc.id}`} doc={doc} project={project} phase={phase} showNotif={showNotif} onSaved={()=>markSaved(`${phase}-${doc.id}`)}/> :
              doc.type==='table' ? <TableEditor key={`${phase}-${doc.id}`} doc={doc} project={project} phase={phase} showNotif={showNotif} onSaved={()=>markSaved(`${phase}-${doc.id}`)}/> :
              doc.type==='asset' ? <AssetEditor key={`${phase}-${doc.id}`} project={project} showNotif={showNotif} onSaved={()=>markSaved(`${phase}-${doc.id}`)}/> :
              doc.type==='uat' ? <UATEditor key={`${phase}-${doc.id}`} project={project} user={user} showNotif={showNotif} onSaved={()=>markSaved(`${phase}-${doc.id}`)}/> : null
            )}
          </div>
        </main>
      </div>

      {/* NOTIFICATION */}
      {notif && (
        <div style={{ position:'fixed',bottom:20,right:20,background:notif.err?'#1A0808':'#0A1A0C',border:`1px solid ${notif.err?'#E07461':'#7FB069'}`,color:notif.err?'#E07461':'#7FB069',padding:'12px 18px',borderRadius:10,fontSize:13,zIndex:300,boxShadow:'0 8px 24px #00000066' }}>
          {notif.err?'⚠ ':'✓ '}{notif.msg}
        </div>
      )}
    </div>
  )
}

function SideBtn({ icon, label, onClick, active, color='#6C8EBF' }) {
  return (
    <button onClick={onClick} style={{ width:'100%',textAlign:'left',background:active?`${color}18`:'transparent',border:`1px solid ${active?color+'33':'transparent'}`,borderRadius:7,color:active?color:'#5A5A7A',padding:'8px 10px',display:'flex',alignItems:'center',gap:8,fontSize:13,marginBottom:2,cursor:'pointer' }}>
      <span style={{ fontSize:14,width:18,textAlign:'center' }}>{icon}</span> {label}
    </button>
  )
}

// ═══════════════════════════════════════════════════════
// DASHBOARD
// ═══════════════════════════════════════════════════════
function Dashboard({ user, onOpenProject, showNotif }) {
  const [stats, setStats] = useState({})
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([api.dashboard(), api.getProjects()])
      .then(([s, p]) => { setStats(s); setProjects(p) })
      .catch(e => showNotif(e.message, true))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <div style={{ display:'flex',alignItems:'center',justifyContent:'center',height:200 }}><Spinner/></div>

  const kpis = [
    { label:'Active Projects', value:stats.total_projects||0, color:'#6C8EBF' },
    { label:'Open Risks',      value:stats.open_risks||0,     color:'#E8A838' },
    { label:'Pending UAT',     value:stats.pending_uat||0,    color:'#9B72CF' },
    { label:'Documents Saved', value:stats.total_docs||0,     color:'#7FB069' },
  ]

  return (
    <div>
      <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:28 }}>
        <div>
          <div style={{ fontFamily:'DM Serif Display,Georgia,serif',fontSize:26,letterSpacing:'-.02em' }}>Dashboard</div>
          <div style={{ color:'#5A5A7A',fontSize:12,marginTop:3 }}>Welcome back, {user.name}</div>
        </div>
        {user.role!=='client' && <a href="#new" onClick={e=>{e.preventDefault();document.dispatchEvent(new CustomEvent('nav-new-project'))}} style={{ background:'linear-gradient(135deg,#6C8EBF,#9B72CF)',borderRadius:8,color:'#fff',padding:'8px 18px',fontWeight:500,border:'none',cursor:'pointer',fontSize:14 }} onClick={()=>window.dispatchEvent(new Event('go-new-project'))}>+ New Project</a>}
      </div>

      <div style={{ display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:14,marginBottom:28 }}>
        {kpis.map(k => (
          <div key={k.label} style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:12,padding:18 }}>
            <div style={{ fontSize:10,textTransform:'uppercase',letterSpacing:'.1em',color:'#5A5A7A',marginBottom:8 }}>{k.label}</div>
            <div style={{ fontFamily:'DM Mono,monospace',fontSize:28,fontWeight:700,color:k.color }}>{k.value}</div>
          </div>
        ))}
      </div>

      <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:14 }}>
        <h2 style={{ fontSize:15,fontWeight:600,color:'#9898B8' }}>Projects</h2>
      </div>
      {projects.length===0 ? (
        <div style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:12,padding:40,textAlign:'center',color:'#3A3A5A' }}>No projects yet. Click "+ New Project" to get started.</div>
      ) : projects.map(p => {
        const ph = PHASES.find(x=>x.id===p.phase)||PHASES[0]
        return (
          <div key={p.id} onClick={()=>onOpenProject(p)} className="hover-border"
            style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:12,padding:20,marginBottom:12,cursor:'pointer',transition:'.2s' }}>
            <div style={{ display:'flex',alignItems:'start',justifyContent:'space-between' }}>
              <div style={{ flex:1 }}>
                <div style={{ display:'flex',alignItems:'center',gap:10,marginBottom:4 }}>
                  <span style={{ fontSize:15,fontWeight:600 }}>{p.name}</span>
                  <span style={{ background:`${ph.color}22`,color:ph.color,border:`1px solid ${ph.color}44`,borderRadius:4,padding:'2px 8px',fontSize:11,fontWeight:500 }}>{ph.label}</span>
                </div>
                <span style={{ fontSize:12,color:'#5A5A7A' }}>{p.client} · {p.manager}</span>
              </div>
              <div style={{ display:'flex',gap:20 }}>
                {[['Risks',p.open_risks,'#E8A838'],['UAT',p.pending_uat,'#9B72CF'],['Docs',p.doc_count,'#7FB069']].map(([l,v,c])=>(
                  <div key={l} style={{ textAlign:'center' }}>
                    <div style={{ fontFamily:'DM Mono,monospace',fontSize:18,fontWeight:700,color:c }}>{v||0}</div>
                    <div style={{ fontSize:10,color:'#5A5A7A' }}>{l}</div>
                  </div>
                ))}
              </div>
            </div>
            <div style={{ height:4,background:'#0D0D16',borderRadius:4,marginTop:12,overflow:'hidden' }}>
              <div style={{ height:4,width:`${p.progress||0}%`,background:`linear-gradient(90deg,${ph.color}88,${ph.color})`,borderRadius:4,transition:'.3s' }}/>
            </div>
            <div style={{ display:'flex',justifyContent:'space-between',marginTop:5 }}>
              <span style={{ fontSize:11,color:'#3A3A5A' }}>{p.start_date||'—'}</span>
              <span style={{ fontSize:11,color:'#5A5A7A' }}>{p.progress||0}% complete</span>
              <span style={{ fontSize:11,color:'#3A3A5A' }}>{p.end_date||'—'}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ═══════════════════════════════════════════════════════
// NEW PROJECT
// ═══════════════════════════════════════════════════════
function NewProject({ user, onSaved, onCancel, showNotif }) {
  const [form, setForm] = useState({ name:'',client:'',manager:user.name,start_date:'',end_date:'',project_type:'Software Development',budget:'',team_members:'',client_contacts:'' })
  const [loading, setLoading] = useState(false)
  const f = k => e => setForm(p=>({...p,[k]:e.target.value}))
  const ipt = { width:'100%',background:'#0D0D16',border:'1px solid #1E1E2E',borderRadius:8,color:'#E8E8F8',padding:'9px 12px',outline:'none' }

  const save = async () => {
    if (!form.name||!form.client) { showNotif('Project name and client required',true); return }
    setLoading(true)
    try { const p = await api.createProject(form); onSaved(p) }
    catch(e) { showNotif(e.message,true) } finally { setLoading(false) }
  }

  return (
    <div>
      <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:24 }}>
        <div style={{ fontFamily:'DM Serif Display,Georgia,serif',fontSize:24,letterSpacing:'-.02em' }}>Create New Project</div>
      </div>
      <div style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:12,padding:24,maxWidth:700 }}>
        <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:14 }}>
          {[['name','Project Name *',false,'text'],['client','Client Name *',false,'text'],['manager','Project Manager',false,'text'],['budget','Budget',false,'text'],['start_date','Start Date',false,'date'],['end_date','End Date',false,'date']].map(([k,l,full,type])=>(
            <div key={k} style={full?{gridColumn:'1/-1'}:{}}>
              <label style={{ fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',color:'#5A5A7A',display:'block',marginBottom:6 }}>{l}</label>
              <input style={ipt} type={type} value={form[k]} onChange={f(k)}/>
            </div>
          ))}
          <div>
            <label style={{ fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',color:'#5A5A7A',display:'block',marginBottom:6 }}>Project Type</label>
            <select style={{...ipt}} value={form.project_type} onChange={f('project_type')}>
              {['Software Development','Web Application','Cloud Migration','Data Analytics','Infrastructure','Consulting'].map(o=><option key={o}>{o}</option>)}
            </select>
          </div>
          <div style={{ gridColumn:'1/-1' }}>
            <label style={{ fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',color:'#5A5A7A',display:'block',marginBottom:6 }}>Team Members <span style={{ color:'#3A3A5A' }}>(comma separated)</span></label>
            <input style={ipt} value={form.team_members} onChange={f('team_members')} placeholder="Alex Kim, Jordan Lee..."/>
          </div>
          <div style={{ gridColumn:'1/-1' }}>
            <label style={{ fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',color:'#5A5A7A',display:'block',marginBottom:6 }}>Client Contacts <span style={{ color:'#3A3A5A' }}>(comma separated)</span></label>
            <input style={ipt} value={form.client_contacts} onChange={f('client_contacts')} placeholder="john@client.com, lisa@client.com..."/>
          </div>
        </div>
        <div style={{ display:'flex',gap:10,marginTop:20 }}>
          <button onClick={save} disabled={loading} style={{ background:'linear-gradient(135deg,#6C8EBF,#9B72CF)',border:'none',borderRadius:8,color:'#fff',padding:'9px 20px',fontWeight:500,cursor:'pointer' }}>
            {loading?<Spinner/>:'Create Project'}
          </button>
          <button onClick={onCancel} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:8,color:'#9898B8',padding:'9px 20px',cursor:'pointer' }}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════
// PHASE OVERVIEW
// ═══════════════════════════════════════════════════════
function PhaseOverview({ project, phase, savedKeys, onSelectDoc }) {
  const ph = PHASES.find(p=>p.id===phase)
  const docs = PHASE_DOCS[phase]||[]
  const saved = docs.filter(d=>savedKeys.has(`${phase}-${d.id}`)).length
  const pct = docs.length>0?Math.round((saved/docs.length)*100):0
  const typeIcon = { form:'≡',table:'⊞',asset:'⊙',uat:'◎' }
  const typeName = { form:'Form',table:'Table',asset:'Asset Audit',uat:'UAT Module' }
  return (
    <div>
      <div style={{ display:'flex',alignItems:'center',gap:10,marginBottom:4 }}>
        <span style={{ fontSize:22,color:ph.color }}>{ph.icon}</span>
        <div style={{ fontFamily:'DM Serif Display,Georgia,serif',fontSize:24,letterSpacing:'-.02em' }}>{ph.label} Phase</div>
      </div>
      <div style={{ color:'#5A5A7A',fontSize:12,marginBottom:20 }}>{project.name} · {saved}/{docs.length} documents saved</div>
      <div style={{ height:6,background:'#12121E',borderRadius:8,marginBottom:24,overflow:'hidden' }}>
        <div style={{ height:6,width:`${pct}%`,background:`linear-gradient(90deg,${ph.color}88,${ph.color})`,borderRadius:8,transition:'.3s' }}/>
      </div>
      <div style={{ display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(200px,1fr))',gap:12 }}>
        {docs.map(d => {
          const isSaved = savedKeys.has(`${phase}-${d.id}`)
          return (
            <button key={d.id} onClick={()=>onSelectDoc(d)} className="hover-border"
              style={{ background:'#12121E',border:`1px solid ${isSaved?ph.color+'44':'#1E1E2E'}`,borderRadius:10,padding:16,cursor:'pointer',textAlign:'left',transition:'.2s' }}>
              <div style={{ fontSize:22,marginBottom:10,color:isSaved?ph.color:'#3A3A5A' }}>{typeIcon[d.type]}</div>
              <div style={{ fontSize:13,fontWeight:600,color:'#E8E8F8',marginBottom:4 }}>{d.label}</div>
              <div style={{ fontSize:11,color:isSaved?ph.color:'#5A5A7A' }}>{isSaved?'✓ Saved':typeName[d.type]}</div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════
// FORM EDITOR
// ═══════════════════════════════════════════════════════
function FormEditor({ doc, project, phase, showNotif, onSaved }) {
  const schema = FORM_SCHEMAS[doc.id]
  const [formData, setFormData] = useState({})
  const [versions, setVersions] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [showHistory, setShowHistory] = useState(false)

  useEffect(() => {
    api.getDocVers(project.id, phase, doc.id)
      .then(vs => {
        setVersions(vs)
        if (vs.length>0) setFormData(vs[0].data||{})
      })
      .catch(()=>{})
      .finally(()=>setLoading(false))
  }, [])

  if (!schema) return <div style={{ padding:40,textAlign:'center',color:'#5A5A7A' }}>Template coming soon.</div>
  if (loading) return <div style={{ display:'flex',justifyContent:'center',padding:60 }}><Spinner/></div>

  const save = async () => {
    setSaving(true)
    try {
      await api.saveDoc(project.id, { phase, doc_id:doc.id, data:formData })
      onSaved()
      showNotif('Document saved!')
      const vs = await api.getDocVers(project.id, phase, doc.id)
      setVersions(vs)
    } catch(e) { showNotif(e.message,true) } finally { setSaving(false) }
  }

  const ipt = { width:'100%',background:'#0D0D16',border:'1px solid #1E1E2E',borderRadius:8,color:'#E8E8F8',padding:'9px 12px',outline:'none',fontSize:14 }

  return (
    <div>
      <div style={{ display:'flex',alignItems:'start',justifyContent:'space-between',marginBottom:24 }}>
        <div>
          <div style={{ fontFamily:'DM Serif Display,Georgia,serif',fontSize:24,letterSpacing:'-.02em' }}>{schema.title}</div>
          <div style={{ color:'#5A5A7A',fontSize:12,marginTop:3 }}>{project.name} · {phase} · v{versions.length+1}</div>
        </div>
        <div style={{ display:'flex',gap:8 }}>
          {versions.length>0 && <button onClick={()=>setShowHistory(true)} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:8,color:'#9898B8',padding:'7px 14px',fontSize:12,cursor:'pointer' }}>History ({versions.length})</button>}
          <button onClick={()=>exportFormPDF(schema,formData,project)} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:8,color:'#9898B8',padding:'7px 14px',fontSize:12,cursor:'pointer' }}>Export PDF</button>
          <button onClick={save} disabled={saving} style={{ background:'linear-gradient(135deg,#6C8EBF,#9B72CF)',border:'none',borderRadius:8,color:'#fff',padding:'7px 16px',fontSize:12,fontWeight:500,cursor:'pointer' }}>
            {saving?<Spinner/>:'Save Document'}
          </button>
        </div>
      </div>

      {schema.sections.map((section,si) => (
        <div key={si} style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:12,padding:22,marginBottom:16 }}>
          <div style={{ fontSize:11,textTransform:'uppercase',letterSpacing:'.1em',color:'#5A5A7A',marginBottom:16,paddingBottom:10,borderBottom:'1px solid #1E1E2E' }}>{section.title}</div>
          <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:14 }}>
            {section.fields.map(field => (
              <div key={field.key} style={field.type==='textarea'?{gridColumn:'1/-1'}:{}}>
                <label style={{ fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',color:'#5A5A7A',display:'block',marginBottom:6 }}>{field.label}</label>
                {field.type==='textarea' ? (
                  <textarea style={{...ipt,resize:'vertical',minHeight:80}} value={formData[field.key]||''} onChange={e=>setFormData(p=>({...p,[field.key]:e.target.value}))}/>
                ) : field.type==='select' ? (
                  <select style={ipt} value={formData[field.key]||''} onChange={e=>setFormData(p=>({...p,[field.key]:e.target.value}))}>
                    <option value="">Select...</option>
                    {field.options.map(o=><option key={o}>{o}</option>)}
                  </select>
                ) : (
                  <input style={ipt} type={field.type||'text'} value={formData[field.key]||''} onChange={e=>setFormData(p=>({...p,[field.key]:e.target.value}))}/>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}

      {showHistory && (
        <Modal onClose={()=>setShowHistory(false)}>
          <div style={{ fontFamily:'DM Serif Display,Georgia,serif',fontSize:20,marginBottom:16 }}>Version History</div>
          {versions.map(v => (
            <div key={v.id} style={{ background:'#0D0D16',border:'1px solid #1E1E2E',borderRadius:8,padding:'10px 14px',marginBottom:6,display:'flex',alignItems:'center',justifyContent:'space-between' }}>
              <span style={{ fontFamily:'DM Mono,monospace',fontSize:12,color:'#6C8EBF' }}>v{v.version}</span>
              <span style={{ fontSize:11,color:'#5A5A7A' }}>{new Date(v.saved_at).toLocaleString()}</span>
              <button onClick={()=>{setFormData(v.data||{});setShowHistory(false);showNotif(`Loaded v${v.version}`)}} style={{ background:'#0A1528',border:'1px solid #6C8EBF44',borderRadius:6,color:'#6C8EBF',padding:'4px 10px',fontSize:11,cursor:'pointer' }}>Load</button>
            </div>
          ))}
          <div style={{ display:'flex',justifyContent:'flex-end',marginTop:16 }}>
            <button onClick={()=>setShowHistory(false)} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:8,color:'#9898B8',padding:'8px 16px',cursor:'pointer' }}>Close</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function exportFormPDF(schema, data, project) {
  const doc = new jsPDF(); let y=20
  doc.setFont('helvetica','bold'); doc.setFontSize(18); doc.setTextColor(44,62,80)
  doc.text(schema.title,105,y,{align:'center'}); y+=8
  doc.setFont('helvetica','normal'); doc.setFontSize(10); doc.setTextColor(120,120,140)
  doc.text(`Project: ${project.name} | ${new Date().toLocaleDateString()}`,105,y,{align:'center'}); y+=12
  doc.setDrawColor(200,200,220); doc.line(15,y,195,y); y+=10
  schema.sections.forEach(s => {
    if(y>260){doc.addPage();y=20}
    doc.setFont('helvetica','bold'); doc.setFontSize(11); doc.setTextColor(80,100,160)
    doc.text(s.title.toUpperCase(),15,y); y+=7
    s.fields.forEach(f => {
      if(y>260){doc.addPage();y=20}
      doc.setFont('helvetica','bold'); doc.setFontSize(9); doc.setTextColor(80,80,100)
      doc.text(f.label+':',15,y); y+=5
      doc.setFont('helvetica','normal'); doc.setFontSize(10); doc.setTextColor(40,40,60)
      const lines=doc.splitTextToSize(data[f.key]||'Not provided',170)
      doc.text(lines,15,y); y+=lines.length*5+4
    }); y+=6
  })
  doc.save(`${schema.title.replace(/\s/g,'_')}_${project.name.replace(/\s/g,'_')}.pdf`)
}

// ═══════════════════════════════════════════════════════
// TABLE EDITOR
// ═══════════════════════════════════════════════════════
function TableEditor({ doc, project, phase, showNotif, onSaved }) {
  const schema = TABLE_SCHEMAS[doc.id]
  const [rows, setRows] = useState([])
  const [editId, setEditId] = useState(null)
  const [editData, setEditData] = useState({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.getRows(project.id, phase, doc.id)
      .then(r => setRows(r))
      .catch(()=>{})
      .finally(()=>setLoading(false))
  }, [])

  if (!schema) return <div style={{ padding:40,textAlign:'center',color:'#5A5A7A' }}>Schema not configured.</div>
  if (loading) return <div style={{ display:'flex',justifyContent:'center',padding:60 }}><Spinner/></div>

  const addRow = async () => {
    const newData = { ...schema.defaults }
    const prefixes = { riskId:'R-', issueId:'IS-', crId:'CR-', taskId:'T-' }
    Object.keys(prefixes).forEach(k => { if(k in newData) newData[k] = prefixes[k]+String(rows.length+1).padStart(3,'0') })
    try {
      const r = await api.addRow(project.id, { phase, doc_id:doc.id, data:newData })
      setRows(p=>[...p,r]); setEditId(r.id); setEditData({...newData}); onSaved()
    } catch(e) { showNotif(e.message,true) }
  }

  const saveEdit = async () => {
    try {
      await api.updateRow(project.id, editId, { data:editData })
      setRows(p=>p.map(r=>r.id===editId?{...r,data:editData}:r))
      setEditId(null); setEditData({}); showNotif('Row saved!')
    } catch(e) { showNotif(e.message,true) }
  }

  const delRow = async (id) => {
    if(!confirm('Delete this row?')) return
    try {
      await api.deleteRow(project.id, id)
      setRows(p=>p.filter(r=>r.id!==id)); showNotif('Row deleted')
    } catch(e) { showNotif(e.message,true) }
  }

  const exportPDF = () => {
    const d = new jsPDF('landscape')
    d.setFont('helvetica','bold'); d.setFontSize(16); d.setTextColor(44,62,80)
    d.text(doc.label,148,18,{align:'center'})
    d.setFontSize(9); d.setFont('helvetica','normal'); d.setTextColor(120,120,140)
    d.text(`${project.name} | ${new Date().toLocaleDateString()}`,148,26,{align:'center'})
    d.autoTable({ head:[schema.columns], body:rows.map(r=>schema.keys.map(k=>r.data?.[k]||'')), startY:32, theme:'striped', headStyles:{fillColor:[70,90,140],textColor:[255,255,255],fontSize:8}, bodyStyles:{fontSize:8} })
    d.save(`${doc.label.replace(/\s/g,'_')}_${project.name.replace(/\s/g,'_')}.pdf`)
  }

  const eIpt = { background:'#08080F',border:'1px solid #2A2A3E',borderRadius:6,color:'#E8E8F8',padding:'5px 8px',outline:'none',fontSize:12 }

  return (
    <div>
      <div style={{ display:'flex',alignItems:'start',justifyContent:'space-between',marginBottom:24 }}>
        <div>
          <div style={{ fontFamily:'DM Serif Display,Georgia,serif',fontSize:24,letterSpacing:'-.02em' }}>{doc.label}</div>
          <div style={{ color:'#5A5A7A',fontSize:12,marginTop:3 }}>{project.name} · {rows.length} records</div>
        </div>
        <div style={{ display:'flex',gap:8 }}>
          <button onClick={exportPDF} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:8,color:'#9898B8',padding:'7px 14px',fontSize:12,cursor:'pointer' }}>Export PDF</button>
          <button onClick={addRow} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:8,color:'#9898B8',padding:'7px 14px',fontSize:12,cursor:'pointer' }}>+ Add Row</button>
        </div>
      </div>

      <div style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:12,overflow:'hidden' }}>
        <div style={{ overflowX:'auto' }}>
          <table style={{ width:'100%',borderCollapse:'collapse' }}>
            <thead>
              <tr style={{ background:'#0D0D16',borderBottom:'1px solid #1E1E2E' }}>
                {schema.columns.map(c=><th key={c} style={{ color:'#5A5A7A',fontSize:10,textTransform:'uppercase',letterSpacing:'.08em',fontWeight:600,padding:'10px 12px',textAlign:'left',whiteSpace:'nowrap' }}>{c}</th>)}
                <th style={{ padding:'10px 12px',textAlign:'right',color:'#5A5A7A',fontSize:10,textTransform:'uppercase',letterSpacing:'.08em' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.length===0 && <tr><td colSpan={schema.columns.length+1} style={{ padding:'60px 20px',textAlign:'center',color:'#3A3A5A' }}>No entries yet. Click "+ Add Row" to begin.</td></tr>}
              {rows.map((row,ri)=>{
                const isEdit = editId===row.id
                return (
                  <tr key={row.id} style={{ borderBottom:'1px solid #12121E',background:isEdit?'#14142A':ri%2===0?'#12121E':'#101018' }}>
                    {schema.keys.map(key=>(
                      <td key={key} style={{ padding:'8px 12px',verticalAlign:'middle' }}>
                        {isEdit ? (
                          schema.selects?.[key] ?
                            <select style={eIpt} value={editData[key]||''} onChange={e=>setEditData(p=>({...p,[key]:e.target.value}))}>
                              {schema.selects[key].map(o=><option key={o}>{o}</option>)}
                            </select> :
                            <input style={{...eIpt,minWidth:key==='description'||key==='mitigation'||key==='actionPlan'?160:80}} type={key.includes('date')||key.includes('Date')||key==='start'||key==='end'?'date':'text'} value={editData[key]||''} onChange={e=>setEditData(p=>({...p,[key]:e.target.value}))}/>
                        ) : (
                          schema.badgeCols.includes(key) && row.data?.[key] ?
                            <Badge val={row.data[key]}/> :
                            <span style={{ color:'#9898B8',fontSize:13 }}>{row.data?.[key]||<span style={{ color:'#3A3A5A' }}>—</span>}</span>
                        )}
                      </td>
                    ))}
                    <td style={{ padding:'8px 12px',textAlign:'right',whiteSpace:'nowrap' }}>
                      {isEdit ? (
                        <><button onClick={saveEdit} style={{ background:'#0A1A0C',border:'1px solid #7FB06944',borderRadius:5,color:'#7FB069',padding:'3px 8px',fontSize:11,cursor:'pointer' }}>✓</button>
                        <button onClick={()=>{setEditId(null);setEditData({})}} style={{ background:'#1A0808',border:'1px solid #E0746144',borderRadius:5,color:'#E07461',padding:'3px 8px',fontSize:11,cursor:'pointer',marginLeft:4 }}>✕</button></>
                      ) : (
                        <><button onClick={()=>{setEditId(row.id);setEditData({...row.data})}} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:5,color:'#9898B8',padding:'3px 8px',fontSize:11,cursor:'pointer' }}>Edit</button>
                        <button onClick={()=>delRow(row.id)} style={{ background:'#1A0808',border:'1px solid #E0746144',borderRadius:5,color:'#E07461',padding:'3px 8px',fontSize:11,cursor:'pointer',marginLeft:4 }}>Del</button></>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════
// ASSET EDITOR
// ═══════════════════════════════════════════════════════
function AssetEditor({ project, showNotif, onSaved }) {
  const [assets, setAssets] = useState([])
  const [editId, setEditId] = useState(null)
  const [editData, setEditData] = useState({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.getAssets(project.id).then(a=>setAssets(a)).catch(()=>{}).finally(()=>setLoading(false))
  }, [])

  if (loading) return <div style={{ display:'flex',justifyContent:'center',padding:60 }}><Spinner/></div>

  const addAsset = async () => {
    const d = { assetId:`AST-${String(assets.length+1).padStart(3,'0')}`,assetName:'',location:'',condition:'Good',image:null,comments:'',approval:'Pending' }
    try {
      const a = await api.addAsset(project.id, d)
      setAssets(p=>[...p,a]); setEditId(a.id); setEditData({...d}); onSaved()
    } catch(e) { showNotif(e.message,true) }
  }

  const saveEdit = async () => {
    try {
      await api.updateAsset(project.id, editId, editData)
      setAssets(p=>p.map(a=>a.id===editId?{...a,...editData}:a))
      setEditId(null); showNotif('Asset saved!')
    } catch(e) { showNotif(e.message,true) }
  }

  const delAsset = async (id) => {
    if(!confirm('Delete asset?')) return
    try { await api.deleteAsset(project.id, id); setAssets(p=>p.filter(a=>a.id!==id)); showNotif('Asset deleted') }
    catch(e) { showNotif(e.message,true) }
  }

  const uploadImg = async (file) => {
    try { const r = await api.uploadFile(file); setEditData(p=>({...p,image:r.url})) }
    catch(e) { showNotif('Upload failed',true) }
  }

  const eIpt = { background:'#08080F',border:'1px solid #2A2A3E',borderRadius:6,color:'#E8E8F8',padding:'5px 8px',outline:'none',fontSize:12 }

  return (
    <div>
      <div style={{ display:'flex',alignItems:'start',justifyContent:'space-between',marginBottom:24 }}>
        <div>
          <div style={{ fontFamily:'DM Serif Display,Georgia,serif',fontSize:24,letterSpacing:'-.02em' }}>Asset Audit</div>
          <div style={{ color:'#5A5A7A',fontSize:12,marginTop:3 }}>{project.name} · {assets.length} assets</div>
        </div>
        <button onClick={addAsset} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:8,color:'#9898B8',padding:'7px 14px',fontSize:12,cursor:'pointer' }}>+ Add Asset</button>
      </div>
      <div style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:12,overflow:'hidden' }}>
        <div style={{ overflowX:'auto' }}>
          <table style={{ width:'100%',borderCollapse:'collapse' }}>
            <thead>
              <tr style={{ background:'#0D0D16',borderBottom:'1px solid #1E1E2E' }}>
                {['Asset ID','Name','Location','Condition','Image','Comments','Approval',''].map(c=><th key={c} style={{ color:'#5A5A7A',fontSize:10,textTransform:'uppercase',letterSpacing:'.08em',fontWeight:600,padding:'10px 12px',textAlign:'left',whiteSpace:'nowrap' }}>{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {assets.length===0 && <tr><td colSpan={8} style={{ padding:'60px 20px',textAlign:'center',color:'#3A3A5A' }}>No assets. Click "+ Add Asset".</td></tr>}
              {assets.map((a,ri)=>{
                const isEdit = editId===a.id
                const d = isEdit ? editData : a
                return (
                  <tr key={a.id} style={{ borderBottom:'1px solid #12121E',background:isEdit?'#14142A':ri%2===0?'#12121E':'#101018' }}>
                    <td style={{ padding:'8px 12px' }}>{isEdit?<input style={{...eIpt,width:80}} value={d.assetId||''} onChange={e=>setEditData(p=>({...p,assetId:e.target.value}))}/>:<span style={{ fontFamily:'DM Mono,monospace',fontSize:11,color:'#6C8EBF' }}>{a.assetId}</span>}</td>
                    <td style={{ padding:'8px 12px' }}>{isEdit?<input style={{...eIpt,width:130}} value={d.assetName||''} onChange={e=>setEditData(p=>({...p,assetName:e.target.value}))}/>:<span style={{ color:'#9898B8' }}>{a.assetName||'—'}</span>}</td>
                    <td style={{ padding:'8px 12px' }}>{isEdit?<input style={{...eIpt,width:100}} value={d.location||''} onChange={e=>setEditData(p=>({...p,location:e.target.value}))}/>:<span style={{ color:'#9898B8' }}>{a.location||'—'}</span>}</td>
                    <td style={{ padding:'8px 12px' }}>{isEdit?<select style={eIpt} value={d.condition||'Good'} onChange={e=>setEditData(p=>({...p,condition:e.target.value}))}>{['Excellent','Good','Fair','Poor','Damaged'].map(o=><option key={o}>{o}</option>)}</select>:<Badge val={a.condition==='Excellent'||a.condition==='Good'?'Approved':a.condition==='Poor'||a.condition==='Damaged'?'Rejected':'Pending'}/>}</td>
                    <td style={{ padding:'8px 12px' }}>
                      {isEdit ? (
                        <label style={{ cursor:'pointer' }}>
                          {d.image ? <img src={d.image} style={{ width:40,height:40,borderRadius:6,objectFit:'cover',border:'1px solid #2A2A3E' }}/> : <div style={{ width:40,height:40,borderRadius:6,background:'#0D0D16',border:'1px solid #2A2A3E',display:'flex',alignItems:'center',justifyContent:'center',color:'#3A3A5A' }}>⊕</div>}
                          <input type="file" accept="image/*" style={{ display:'none' }} onChange={e=>uploadImg(e.target.files[0])}/>
                        </label>
                      ) : a.image ? <img src={a.image} style={{ width:40,height:40,borderRadius:6,objectFit:'cover',border:'1px solid #2A2A3E' }}/> : <span style={{ color:'#3A3A5A' }}>—</span>}
                    </td>
                    <td style={{ padding:'8px 12px' }}>{isEdit?<input style={{...eIpt,width:130}} value={d.comments||''} onChange={e=>setEditData(p=>({...p,comments:e.target.value}))}/>:<span style={{ color:'#9898B8',fontSize:12 }}>{a.comments||'—'}</span>}</td>
                    <td style={{ padding:'8px 12px' }}>{isEdit?<select style={eIpt} value={d.approval||'Pending'} onChange={e=>setEditData(p=>({...p,approval:e.target.value}))}>{['Pending','Approved','Rejected'].map(o=><option key={o}>{o}</option>)}</select>:<Badge val={a.approval||'Pending'}/>}</td>
                    <td style={{ padding:'8px 12px',textAlign:'right',whiteSpace:'nowrap' }}>
                      {isEdit ? (
                        <><button onClick={saveEdit} style={{ background:'#0A1A0C',border:'1px solid #7FB06944',borderRadius:5,color:'#7FB069',padding:'3px 8px',fontSize:11,cursor:'pointer' }}>✓</button>
                        <button onClick={()=>setEditId(null)} style={{ background:'#1A0808',border:'1px solid #E0746144',borderRadius:5,color:'#E07461',padding:'3px 8px',fontSize:11,cursor:'pointer',marginLeft:4 }}>✕</button></>
                      ) : (
                        <><button onClick={()=>{setEditId(a.id);setEditData({...a})}} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:5,color:'#9898B8',padding:'3px 8px',fontSize:11,cursor:'pointer' }}>Edit</button>
                        <button onClick={()=>delAsset(a.id)} style={{ background:'#1A0808',border:'1px solid #E0746144',borderRadius:5,color:'#E07461',padding:'3px 8px',fontSize:11,cursor:'pointer',marginLeft:4 }}>Del</button></>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════
// UAT EDITOR
// ═══════════════════════════════════════════════════════
function UATEditor({ project, user, showNotif, onSaved }) {
  const [cases, setCases] = useState([])
  const [view, setView] = useState(user.role==='client'?'client':'pm')
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState(null)

  useEffect(() => {
    api.getUAT(project.id).then(c=>setCases(c)).catch(()=>{}).finally(()=>setLoading(false))
  }, [])

  if (loading) return <div style={{ display:'flex',justifyContent:'center',padding:60 }}><Spinner/></div>

  const passed = cases.filter(c=>c.status==='Passed').length
  const failed = cases.filter(c=>c.status==='Failed').length
  const pending = cases.filter(c=>c.status==='Pending').length
  const pct = cases.length>0?Math.round((passed/cases.length)*100):0

  const addCase = () => setModal({ id:null,testId:`UAT-${String(cases.length+1).padStart(3,'0')}`,scenario:'',steps:'',expectedResult:'',status:'Pending' })

  const saveCase = async (data) => {
    try {
      if (data.id) {
        await api.updateUAT(project.id, data.id, data)
        setCases(p=>p.map(c=>c.id===data.id?{...c,...data}:c))
      } else {
        const c = await api.addUAT(project.id, data)
        setCases(p=>[...p,c]); onSaved()
      }
      setModal(null); showNotif('Test case saved!')
    } catch(e) { showNotif(e.message,true) }
  }

  const delCase = async (id) => {
    if(!confirm('Delete test case?')) return
    try { await api.deleteUAT(project.id, id); setCases(p=>p.filter(c=>c.id!==id)); showNotif('Deleted') }
    catch(e) { showNotif(e.message,true) }
  }

  const submitResponse = async (id, response, status) => {
    try {
      await api.updateUAT(project.id, id, { clientResponse:response, status })
      setCases(p=>p.map(c=>c.id===id?{...c,clientResponse:response,status}:c))
      showNotif(status==='Passed'?'Marked as Passed!':'Marked as Failed')
    } catch(e) { showNotif(e.message,true) }
  }

  return (
    <div>
      <div style={{ display:'flex',alignItems:'start',justifyContent:'space-between',marginBottom:20 }}>
        <div>
          <div style={{ fontFamily:'DM Serif Display,Georgia,serif',fontSize:24,letterSpacing:'-.02em' }}>UAT Management</div>
          <div style={{ color:'#5A5A7A',fontSize:12,marginTop:3 }}>{project.name} · {cases.length} test cases</div>
        </div>
        <div style={{ display:'flex',gap:8,alignItems:'center' }}>
          {user.role!=='client' && (
            <div style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:8,display:'flex',overflow:'hidden' }}>
              {['pm','client'].map(v=><button key={v} onClick={()=>setView(v)} style={{ border:'none',background:view===v?'#16162A':'transparent',color:view===v?'#E8E8F8':'#5A5A7A',padding:'6px 14px',fontSize:12,cursor:'pointer' }}>{v==='pm'?'PM View':'Client View'}</button>)}
            </div>
          )}
          {user.role!=='client' && <button onClick={addCase} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:8,color:'#9898B8',padding:'7px 14px',fontSize:12,cursor:'pointer' }}>+ Add Test</button>}
        </div>
      </div>

      <div style={{ display:'flex',gap:12,marginBottom:20 }}>
        {[['Total',cases.length,'#9898B8'],['Passed',passed,'#7FB069'],['Failed',failed,'#E07461'],['Pending',pending,'#E8A838']].map(([l,v,c])=>(
          <div key={l} style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:8,padding:'12px 16px',textAlign:'center' }}>
            <div style={{ fontFamily:'DM Mono,monospace',fontSize:22,fontWeight:700,color:c }}>{v}</div>
            <div style={{ fontSize:10,color:'#5A5A7A',marginTop:2 }}>{l}</div>
          </div>
        ))}
        <div style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:8,flex:1,padding:'12px 16px',display:'flex',alignItems:'center',gap:12 }}>
          <div style={{ flex:1,background:'#0D0D16',borderRadius:6,height:8,overflow:'hidden' }}>
            <div style={{ height:8,background:'linear-gradient(90deg,#7FB069,#7FB06988)',width:`${pct}%`,transition:'.3s' }}/>
          </div>
          <span style={{ fontFamily:'DM Mono,monospace',fontSize:16,fontWeight:700,color:'#7FB069' }}>{pct}%</span>
        </div>
      </div>

      {view==='client' ? (
        <div>
          {cases.length===0 ? <div style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:12,padding:40,textAlign:'center',color:'#3A3A5A' }}>No test cases assigned.</div> :
          cases.map(c => <ClientUATCard key={c.id} c={c} onSubmit={submitResponse}/>)}
        </div>
      ) : (
        <div style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:12,overflow:'hidden' }}>
          <div style={{ overflowX:'auto' }}>
            <table style={{ width:'100%',borderCollapse:'collapse' }}>
              <thead>
                <tr style={{ background:'#0D0D16',borderBottom:'1px solid #1E1E2E' }}>
                  {['Test ID','Scenario','Steps','Expected','Client Response','Status',''].map(h=><th key={h} style={{ color:'#5A5A7A',fontSize:10,textTransform:'uppercase',letterSpacing:'.08em',fontWeight:600,padding:'10px 12px',textAlign:'left',whiteSpace:'nowrap' }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {cases.length===0 && <tr><td colSpan={7} style={{ padding:'60px 20px',textAlign:'center',color:'#3A3A5A' }}>No test cases. Click "+ Add Test".</td></tr>}
                {cases.map((c,ri)=>(
                  <tr key={c.id} style={{ borderBottom:'1px solid #12121E',background:ri%2===0?'#12121E':'#101018' }}>
                    <td style={{ padding:'8px 12px' }}><span style={{ fontFamily:'DM Mono,monospace',fontSize:11,color:'#9B72CF' }}>{c.testId}</span></td>
                    <td style={{ padding:'8px 12px',maxWidth:160 }}><span style={{ color:'#E8E8F8',fontSize:13 }}>{c.scenario||'—'}</span></td>
                    <td style={{ padding:'8px 12px',maxWidth:140 }}><span style={{ color:'#9898B8',fontSize:12 }}>{(c.steps||'—').substring(0,50)}{c.steps?.length>50?'...':''}</span></td>
                    <td style={{ padding:'8px 12px',maxWidth:140 }}><span style={{ color:'#9898B8',fontSize:12 }}>{(c.expectedResult||'—').substring(0,50)}{c.expectedResult?.length>50?'...':''}</span></td>
                    <td style={{ padding:'8px 12px',maxWidth:140 }}><span style={{ color:'#9B72CF',fontSize:12 }}>{c.clientResponse||'—'}</span></td>
                    <td style={{ padding:'8px 12px' }}><Badge val={c.status||'Pending'}/></td>
                    <td style={{ padding:'8px 12px',textAlign:'right',whiteSpace:'nowrap' }}>
                      <button onClick={()=>setModal({...c})} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:5,color:'#9898B8',padding:'3px 8px',fontSize:11,cursor:'pointer' }}>Edit</button>
                      <button onClick={()=>delCase(c.id)} style={{ background:'#1A0808',border:'1px solid #E0746144',borderRadius:5,color:'#E07461',padding:'3px 8px',fontSize:11,cursor:'pointer',marginLeft:4 }}>Del</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modal && <UATModal data={modal} onSave={saveCase} onClose={()=>setModal(null)}/>}
    </div>
  )
}

function ClientUATCard({ c, onSubmit }) {
  const [response, setResponse] = useState(c.clientResponse||'')
  const submitted = c.status!=='Pending'&&c.clientResponse
  return (
    <div style={{ background:'#12121E',border:'1px solid #1E1E2E',borderRadius:12,padding:18,marginBottom:12 }}>
      <div style={{ fontFamily:'DM Mono,monospace',fontSize:11,color:'#9B72CF',marginBottom:4 }}>{c.testId}</div>
      <div style={{ fontSize:15,fontWeight:500,marginBottom:12 }}>{c.scenario||'Untitled'}</div>
      <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,marginBottom:14 }}>
        {[['Steps',c.steps],['Expected Result',c.expectedResult]].map(([l,v])=>(
          <div key={l}><div style={{ fontSize:10,textTransform:'uppercase',letterSpacing:'.07em',color:'#5A5A7A',marginBottom:4 }}>{l}</div><div style={{ fontSize:12,color:'#9898B8' }}>{v||'—'}</div></div>
        ))}
      </div>
      {submitted ? (
        <div style={{ background:'#0D0D16',border:'1px solid #1E1E2E',borderRadius:8,padding:12 }}>
          <div style={{ fontSize:10,textTransform:'uppercase',color:'#5A5A7A',marginBottom:6 }}>Your Response</div>
          <div style={{ fontSize:13,color:'#9898B8',marginBottom:8 }}>{c.clientResponse}</div>
          <Badge val={c.status}/>
        </div>
      ) : (
        <>
          <textarea value={response} onChange={e=>setResponse(e.target.value)} placeholder="Describe your test result..." rows={2}
            style={{ width:'100%',background:'#0D0D16',border:'1px solid #1E1E2E',borderRadius:8,color:'#E8E8F8',padding:'10px 12px',resize:'none',outline:'none',marginBottom:10,fontSize:14 }}/>
          <div style={{ display:'flex',gap:8 }}>
            <button onClick={()=>onSubmit(c.id,response,'Passed')} style={{ background:'#0A1A0C',border:'1px solid #7FB06944',borderRadius:7,color:'#7FB069',padding:'8px 16px',fontSize:13,fontWeight:500,cursor:'pointer' }}>✓ Pass</button>
            <button onClick={()=>onSubmit(c.id,response,'Failed')} style={{ background:'#1A0808',border:'1px solid #E0746144',borderRadius:7,color:'#E07461',padding:'8px 16px',fontSize:13,fontWeight:500,cursor:'pointer' }}>✕ Fail</button>
          </div>
        </>
      )}
    </div>
  )
}

function UATModal({ data, onSave, onClose }) {
  const [form, setForm] = useState({ ...data })
  const ipt = { width:'100%',background:'#0D0D16',border:'1px solid #1E1E2E',borderRadius:8,color:'#E8E8F8',padding:'9px 12px',outline:'none',marginBottom:14,fontSize:14 }
  return (
    <Modal onClose={onClose}>
      <div style={{ fontFamily:'DM Serif Display,Georgia,serif',fontSize:20,marginBottom:16 }}>{form.id?'Edit Test Case':'New Test Case'}</div>
      {[['testId','Test ID','text'],['scenario','Scenario','text']].map(([k,l,t])=>(
        <div key={k}><label style={{ fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',color:'#5A5A7A',display:'block',marginBottom:6 }}>{l}</label><input style={ipt} type={t} value={form[k]||''} onChange={e=>setForm(p=>({...p,[k]:e.target.value}))}/></div>
      ))}
      {[['steps','Steps'],['expectedResult','Expected Result']].map(([k,l])=>(
        <div key={k}><label style={{ fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',color:'#5A5A7A',display:'block',marginBottom:6 }}>{l}</label><textarea style={{...ipt,resize:'vertical',minHeight:70}} value={form[k]||''} onChange={e=>setForm(p=>({...p,[k]:e.target.value}))}/></div>
      ))}
      <div><label style={{ fontSize:11,textTransform:'uppercase',letterSpacing:'.07em',color:'#5A5A7A',display:'block',marginBottom:6 }}>Status</label>
        <select style={ipt} value={form.status||'Pending'} onChange={e=>setForm(p=>({...p,status:e.target.value}))}>
          {['Pending','Passed','Failed','Blocked'].map(o=><option key={o}>{o}</option>)}
        </select>
      </div>
      <div style={{ display:'flex',gap:8,justifyContent:'flex-end',marginTop:4,paddingTop:16,borderTop:'1px solid #1E1E2E' }}>
        <button onClick={onClose} style={{ background:'#12121E',border:'1px solid #2A2A3E',borderRadius:8,color:'#9898B8',padding:'8px 16px',cursor:'pointer' }}>Cancel</button>
        <button onClick={()=>onSave(form)} style={{ background:'linear-gradient(135deg,#6C8EBF,#9B72CF)',border:'none',borderRadius:8,color:'#fff',padding:'8px 16px',fontWeight:500,cursor:'pointer' }}>Save</button>
      </div>
    </Modal>
  )
}
