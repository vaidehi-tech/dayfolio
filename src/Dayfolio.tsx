import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  SlidersHorizontal, Target, Plus, Check, ChevronLeft, ChevronRight, X,
  Sparkles, Sun, Droplets, Moon, Footprints, Heart, Search,
  CalendarDays, Trash2, RotateCcw, Lock
} from 'lucide-react'
import { ResponsiveContainer, PieChart, Pie, Cell, RadarChart, PolarGrid, PolarAngleAxis, Radar } from 'recharts'
import './dayfolio.css'
import { daysInMonth, formatLocalDate, getCurrentClockSnapshot, isFutureDateInCurrentMonth, recentLocalDates } from './utils/dateHelpers'
import { calculateStreak, toggleTaskCompletion } from './utils/calculations'
import { persistAppData, resetAppData, restoreDemoAppData } from './services/appDataAdapter'
import type {
  AppData,
  AppGoal as Goal,
  AppJournalEntry as JournalEntry,
  AppMoodEntry as MoodEntry,
  AppPreferences as Preferences,
  AppTracker as Tracker,
} from './services/appDataAdapter'
import AppLayout from './components/layout/AppLayout'
import type { AppView } from './types/index'
import Dashboard from './features/dashboard/Dashboard'

const INITIAL_CLOCK = getCurrentClockSnapshot()

function App({ initialData }: { initialData: AppData }) {
  const [data, setData] = useState<AppData>(initialData)
  const updateAppData = (updater: Parameters<typeof setData>[0]) => setData(current => {
    const updated = typeof updater === 'function' ? updater(current) : updater
    return updated === current ? current : { ...updated, dataOrigin: 'user' }
  })
  const [view, setView] = useState<AppView>('Overview')
  const [clock, setClock] = useState(INITIAL_CLOCK)
  const [year, setYear] = useState(INITIAL_CLOCK.year)
  const [checkIn, setCheckIn] = useState(false)
  const [selectedMood, setSelectedMood] = useState('Happy')
  const [toast, setToast] = useState('')
  const [createTracker, setCreateTracker] = useState(false)
  const [createGoal, setCreateGoal] = useState(false)
  const [checkInDate, setCheckInDate] = useState(INITIAL_CLOCK.today)
  const previousClockDate = useRef(INITIAL_CLOCK.today)
  const previousClockYear = useRef(INITIAL_CLOCK.year)
  const storageWarningShown = useRef(false)

  useEffect(() => {
    const result = persistAppData(data)
    if (!result.saved) {
      if (!storageWarningShown.current) {
        storageWarningShown.current = true
        setToast('Your changes could not be saved on this device')
      }
      return
    }
    storageWarningShown.current = false
  }, [data])
  useEffect(() => {
    const refreshClock = () => setClock(getCurrentClockSnapshot())
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refreshClock()
    }
    const interval = window.setInterval(refreshClock, 60_000)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [])
  useEffect(() => {
    const previousDate = previousClockDate.current
    previousClockDate.current = clock.today
    if (previousDate !== clock.today) {
      setCheckInDate(selectedDate => selectedDate === previousDate ? clock.today : selectedDate)
    }
  }, [clock.today])
  useEffect(() => {
    const previousYear = previousClockYear.current
    previousClockYear.current = clock.year
    if (previousYear !== clock.year) {
      setYear(selectedYear => selectedYear === previousYear ? clock.year : selectedYear)
    }
  }, [clock.year])
  useEffect(() => {
    document.documentElement.dataset.theme = data.preferences.theme
    document.documentElement.style.setProperty('--accent', data.preferences.accent)
    document.documentElement.style.setProperty('--sage', data.preferences.accent)
  }, [data.preferences])
  useEffect(() => { if (!toast) return; const t=setTimeout(()=>setToast(''),2400); return()=>clearTimeout(t) }, [toast])

  const { today, greeting: greet, dayOfYear, todayLabel } = clock
  const saveMood = () => {
    const key = checkInDate + '-checkin'
    const awardedKey = key + '-awarded'
    updateAppData(d => {
      const alreadyAwarded = d.tasks[awardedKey]
      return {
        ...d,
        moods: { ...d.moods, [checkInDate]: { mood: selectedMood, note: d.moods[checkInDate]?.note || '' } },
        tasks: { ...d.tasks, [key]: true, [awardedKey]: true },
        points: alreadyAwarded ? d.points : d.points + 5
      }
    })
    setCheckIn(false); setToast('Mood saved')
  }

  const toggleTask = (id: string) => {
    const key = `${today}-${id}`
    const transition = toggleTaskCompletion(data.tasks, data.points, key)
    updateAppData(current => {
      const latest = toggleTaskCompletion(current.tasks, current.points, key)
      return { ...current, tasks: latest.tasks, points: latest.points }
    })
    if (transition.awardedPoints) setToast('+5 Growth points')
  }

  const taskKeys=['water','move','study','journal']
  const completedCount=taskKeys.filter(id=>data.tasks[today+'-'+id]).length
  const completion=Math.round(completedCount/taskKeys.length*100)
  const streak = calculateStreak(data.tasks, today)

  const restoreDemo=()=>{
    const result=restoreDemoAppData()
    if (!result.saved) { setToast('Demo data could not be saved on this device'); return }
    setData(result.data)
    setToast('Demo data restored')
  }
  const resetData=()=>{
    if (!window.confirm('Clear active InnerQuest data? Your original Dayfolio backup will remain untouched.')) return
    const result=resetAppData()
    if (!result.saved) { setToast('InnerQuest data could not be cleared on this device'); return }
    setData(result.data)
    setToast('InnerQuest data cleared')
  }

  return <AppLayout activeView={view} name={data.preferences.name} points={data.points} onNavigate={setView} onCheckIn={()=>{setCheckInDate(today);setCheckIn(true)}}>
        {view==='Overview' && <Dashboard data={data} streak={streak} greeting={greet} todayLabel={todayLabel} dayOfYear={dayOfYear} completion={completion} completedCount={completedCount} today={today} taskIds={taskKeys} onToggleTask={toggleTask} onNavigate={setView} onCheckIn={()=>{setCheckInDate(today);setCheckIn(true)}}/>}
        {view==='Year in Pixels' && <YearPixels year={year} today={today} setYear={setYear} moods={data.moods} moodColors={data.preferences.moodColors} setCheckIn={(date:string)=>{setCheckInDate(date);setSelectedMood(data.moods[date]?.mood || 'Happy');setCheckIn(true)}}/>}
        {view==='My Trackers' && <Trackers data={data} setData={updateAppData} today={today} openCreate={()=>setCreateTracker(true)}/>}
        {view==='Goals & Challenges' && <Goals data={data} setData={updateAppData} today={today} openCreate={()=>setCreateGoal(true)}/>}
        {view==='Daily Journal' && <Journal data={data} setData={updateAppData} today={today}/>}
        {view==='My Achievements' && <Achievements data={data} streak={streak}/>}
        {view==='Growth Insights' && <Insights data={data} setView={setView}/>}
        {view==='Settings' && <Settings data={data} setData={updateAppData} resetData={resetData} restoreDemoData={restoreDemo}/>}
    <AnimatePresence>{checkIn && <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={()=>setCheckIn(false)}><motion.div className="modal checkin-modal" initial={{y:30,scale:.96}} animate={{y:0,scale:1}} exit={{y:20,scale:.96}} onMouseDown={e=>e.stopPropagation()}><button className="modal-close" onClick={()=>setCheckIn(false)}><X size={18}/></button><div className="modal-icon"><Sun size={24}/></div><h2>How are you feeling?</h2><p>{checkInDate===today?'Today':checkInDate} · Take a breath and check in with yourself.</p><div className="mood-options">{Object.entries(data.preferences.moodColors).map(([mood,color])=> <button key={mood} className={selectedMood===mood?'selected':''} onClick={()=>setSelectedMood(mood)}><span style={{background:color}}/><strong>{mood}</strong></button>)}</div><button className="primary-button" onClick={saveMood}>Save check-in <Check size={17}/></button></motion.div></motion.div>}</AnimatePresence>

    <AnimatePresence>{createTracker && <CreateTrackerModal close={()=>setCreateTracker(false)} add={(tracker: Tracker)=>{updateAppData(d=>({...d,trackers:[...d.trackers,tracker]}));setCreateTracker(false);setToast('Tracker created')}}/>}</AnimatePresence>
      <AnimatePresence>{createGoal && <CreateGoalModal close={()=>setCreateGoal(false)} add={(goal: Goal)=>{updateAppData(d=>({...d,goals:[...d.goals,goal]}));setCreateGoal(false);setToast('Goal created')}}/>}</AnimatePresence>
    <AnimatePresence>{toast && <motion.div className="toast" initial={{y:20,opacity:0}} animate={{y:0,opacity:1}} exit={{y:20,opacity:0}}><Sparkles size={16}/>{toast}</motion.div>}</AnimatePresence>
  </AppLayout>
}

function YearPixels({year,today,setYear,moods,moodColors,setCheckIn}:any){
 const months=['January','February','March','April','May','June','July','August','September','October','November','December']
 const currentMonthEntries=Object.keys(moods).filter(date=>date.slice(0,7)===today.slice(0,7)).length
 return <><div className="section-heading"><div><p className="eyebrow">YOUR YEAR</p><h1>Year in Pixels</h1><p>Every day is a small part of the whole.</p></div><div className="year-switch"><button onClick={()=>setYear(year-1)}><ChevronLeft size={18}/></button><strong>{year}</strong><button onClick={()=>setYear(year+1)}><ChevronRight size={18}/></button></div></div><div className="pixels-layout"><div className="pixels-card card">{months.map((month,m)=>{const count=daysInMonth(year,m);return <div className="month-grid" key={month}><h3>{month.slice(0,3)}</h3><div className="month-squares">{Array.from({length:count},(_,i)=>{const key=`${year}-${String(m+1).padStart(2,'0')}-${String(i+1).padStart(2,'0')}`;const mood=moods[key]?.mood;return <button key={key} title={`${month} ${i+1}: ${mood||'Unrecorded'}`} className="pixel" style={{background:mood?moodColors[mood]:isFutureDateInCurrentMonth(key,today)?'#F1F0EA':'#ECEBE5'}} onClick={()=>setCheckIn(key)}><span>{i+1}</span></button>})}</div></div>})}</div><aside className="pixels-side"><div className="card legend-card"><h3>Mood palette</h3>{Object.entries(moodColors).map(([m,c])=><div className="legend-row" key={m}><span style={{background:c as string}}/><strong>{m}</strong><small>{Object.values(moods).filter((x:any)=>x.mood===m).length} days</small></div>)}</div><div className="card insight-card"><Sparkles size={18}/><div><strong>This month</strong><p>{currentMonthEntries} mood check-ins recorded.</p></div></div></aside></div></>
}

function Trackers({data,setData,today,openCreate}:any){
 const [editing,setEditing]=useState<Tracker|null>(null)
 const update=(id:string,value:number)=>setData((d:AppData)=>({...d,trackers:d.trackers.map(t=>t.id===id?{...t,entries:{...t.entries,[today]:value}}:t)}))
 const remove=(id:string)=>setData((d:AppData)=>({...d,trackers:d.trackers.filter(t=>t.id!==id)}))
 const iconFor=(name:string)=>name==='sleep'?Moon:name==='move'?Footprints:name==='water'?Droplets:Heart
 return <><div className="section-heading"><div><p className="eyebrow">DAILY TRACKING</p><h1>My Trackers</h1><p>Notice the small patterns that shape your life.</p></div><button className="primary-button" onClick={openCreate}><Plus size={17}/> Create tracker</button></div><div className="tracker-grid">{data.trackers.map((t:Tracker)=>{const Icon=iconFor(t.icon);const value=t.entries[today]||0;const pct=Math.min(100,Math.round(value/t.target*100));return <div className="tracker-card card" key={t.id}><div className="tracker-top"><div className="tracker-icon" style={{background:t.color+'22',color:t.color}}><Icon size={21}/></div><div className="card-actions"><button onClick={()=>setEditing(t)} aria-label={`Edit ${t.name}`}><SlidersHorizontal size={15}/></button><button onClick={()=>remove(t.id)} aria-label="Delete tracker"><Trash2 size={15}/></button></div></div><p className="eyebrow">{t.category}</p><h2>{t.name}</h2><div className="tracker-value"><strong>{value}</strong><span>/ {t.target}</span></div><div className="progress"><span style={{width:pct+'%',background:t.color}}/></div><div className="stepper"><button onClick={()=>update(t.id,Math.max(0,value-1))}>−</button><span>{pct}% today</span><button onClick={()=>update(t.id,value+1)}>+</button></div></div>})}</div>{editing&&<CreateTrackerModal close={()=>setEditing(null)} initial={editing} add={(updated:Tracker)=>{setData((d:AppData)=>({...d,trackers:d.trackers.map(t=>t.id===updated.id?updated:t)}));setEditing(null)}}/>}</>
}

function Goals({data,setData,today,openCreate}:any){
 const [editing,setEditing]=useState<Goal|null>(null)
 const toggle=(goalId:string,date=today)=>setData((d:AppData)=>{const goal=d.goals.find(g=>g.id===goalId);if(!goal)return d;const completed=!goal.completed[date];const pointsKey=`goal-${goalId}-${date}-awarded`;const already=d.tasks[pointsKey];return {...d,goals:d.goals.map(g=>g.id===goalId?{...g,completed:{...g.completed,[date]:completed}}:g),tasks:{...d.tasks,[pointsKey]:completed||already},points:completed&&!already?d.points+5:d.points}})
 const remove=(id:string)=>setData((d:AppData)=>({...d,goals:d.goals.filter(g=>g.id!==id)}))
 const completedCount=(g:Goal)=>Object.values(g.completed).filter(Boolean).length
 return <><div className="section-heading"><div><p className="eyebrow">GROW WITH INTENTION</p><h1>Goals & Challenges</h1><p>Small promises, kept with kindness.</p></div><button className="primary-button" onClick={openCreate}><Plus size={17}/> New goal</button></div><div className="goal-grid">{data.goals.map((g:Goal)=>{const count=completedCount(g);const pct=Math.min(100,Math.round(count/g.target*100));const goalDates=recentLocalDates(today,Math.min(g.target,14));return <div className="goal-card card" key={g.id}><div className="goal-card-top"><div className="goal-badge"><Target size={20}/></div><div className="card-actions"><button onClick={()=>setEditing(g)} aria-label={`Edit ${g.title}`}><SlidersHorizontal size={15}/></button><button onClick={()=>remove(g.id)} aria-label="Delete goal"><Trash2 size={15}/></button></div></div><p className="eyebrow">{g.category}</p><h2>{g.title}</h2><div className="goal-stat"><strong>{count}</strong><span>of {g.target} completed days</span></div><div className="progress"><span style={{width:`${pct}%`}}/></div><div className="challenge-dates">{goalDates.map((key:string)=> <button key={key} title={key} className={g.completed[key]?'goal-day done':'goal-day'} onClick={()=>toggle(g.id,key)}>{g.completed[key]?<Check size={12}/>:Number(key.slice(-2))}</button>)}</div><div className="goal-footer"><span>{pct}% complete</span><button className={g.completed[today]?'goal-done':'goal-open'} onClick={()=>toggle(g.id,today)}>{g.completed[today]?<><Check size={16}/> Complete</>:<><Plus size={16}/> Mark done</>}</button></div></div>})}</div>{editing&&<CreateGoalModal close={()=>setEditing(null)} initial={editing} add={(updated:Goal)=>{setData((d:AppData)=>({...d,goals:d.goals.map(g=>g.id===updated.id?updated:g)}));setEditing(null)}}/>}</>
}

function Journal({data,setData,today}:any){
 const [query,setQuery]=useState('')
 const [selectedDate,setSelectedDate]=useState(today)
 const entry=data.journals[selectedDate]||{text:'',gratitude:'',highlight:''}
 const update=(field:keyof JournalEntry,value:string)=>setData((d:AppData)=>({...d,journals:{...d.journals,[selectedDate]:{...(d.journals[selectedDate]||{text:'',gratitude:'',highlight:''}),[field]:value}}}))
 const save=()=>setData((d:AppData)=>{const key=selectedDate+'-journal-awarded';const already=d.tasks[key];return {...d,tasks:{...d.tasks,[selectedDate+'-journal']:true,[key]:true},points:already?d.points:d.points+5}})
 const remove=()=>setData((d:AppData)=>{const journals:{[key:string]:JournalEntry}={...d.journals};delete journals[selectedDate];return {...d,journals}})
 const dates=Object.keys(data.journals).filter(k=>k!==today).filter(k=>JSON.stringify(data.journals[k]).toLowerCase().includes(query.toLowerCase())).reverse()
 return <><div className="section-heading"><div><p className="eyebrow">PRIVATE & PERSONAL</p><h1>Daily Journal</h1><p>{formatLocalDate(selectedDate)}</p></div><div className="journal-actions"><button className="secondary-button" onClick={remove}><Trash2 size={15}/> Delete</button><button className="primary-button" onClick={save}><Check size={17}/> Save entry</button></div></div><div className="journal-layout"><section className="card journal-editor"><div className="journal-label"><Lock size={14}/> Private entry</div><textarea aria-label="Journal text" value={entry?.text||''} onChange={e=>update('text',e.target.value)} placeholder="Write freely... What is on your mind today?"/><div className="guided"><label><span>I'm grateful for</span><input aria-label="Gratitude" value={entry?.gratitude||''} onChange={e=>update('gratitude',e.target.value)} placeholder="Three small things..."/></label><label><span>Today's highlight</span><input aria-label="Highlight" value={entry?.highlight||''} onChange={e=>update('highlight',e.target.value)} placeholder="A moment worth remembering..."/></label></div></section><aside className="journal-aside"><div className="card prompt-card"><Sparkles size={18}/><p className="eyebrow">A GENTLE PROMPT</p><h3>What made you feel most yourself today?</h3><button onClick={()=>update('text',(entry?.text?'':'')+'What made me feel most myself today was ')}>Use prompt</button></div><div className="card past-card"><div className="past-heading"><h3>Past reflections</h3><Search size={14}/></div><input className="journal-search" aria-label="Search journal" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search entries"/> {dates.map(k=><button key={k} onClick={()=>setSelectedDate(k)}><CalendarDays size={15}/><span>{k}<small>{data.journals[k]?.text?.slice(0,28)||'A quiet entry'}...</small></span></button>)}</div></aside></div></>
}

function Achievements({data}:any){const items=[['First Step','Your first completed activity','🌱',data.points>0],['Growing','7-day streak','🌿',true],['Consistent','30-day streak','🌳',false],['Flourishing','60-day streak','🌸',false],['Unstoppable','100-day streak','🔥',false],['Goal Getter','Complete your first goal','🎯',false]];return <><div className="section-heading"><div><p className="eyebrow">YOUR LITTLE WINS</p><h1>Achievements</h1><p>Growth deserves to be celebrated.</p></div><div className="points-big"><Sparkles size={18}/><strong>{data.points}</strong><span>Bloom Points</span></div></div><div className="badge-grid">{items.map(([name,desc,icon,earned]:any)=><motion.div whileHover={{y:-4}} className={`badge-card card ${earned?'earned':'locked'}`} key={name}><div className="badge-emoji">{icon}</div><h3>{name}</h3><p>{desc}</p>{earned?<span className="earned-label"><Check size={13}/> Earned</span>:<span className="locked-label"><Lock size={13}/> Keep growing</span>}</motion.div>)}</div></>
}

function Insights({data,setView}:any){
 const moodEntries=Object.values(data.moods) as MoodEntry[]
 const moodNames=['Amazing','Happy','Neutral','Sad','Stressed']
 const pie=moodNames.map(name=>({name,value:moodEntries.filter(m=>m.mood===name).length,color:data.preferences.moodColors[name]})).filter(item=>item.value>0)
 const total=moodEntries.length||1
 const dominant=[...pie].sort((first,second)=>second.value-first.value)[0]
 const goalCount=data.goals.reduce((sum:number,goal:Goal)=>sum+Object.values(goal.completed).filter(Boolean).length,0)
 const trackerCount=data.trackers.reduce((sum:number,tracker:Tracker)=>sum+Object.keys(tracker.entries).length,0)
 const journalCount=(Object.values(data.journals) as JournalEntry[]).filter(entry=>entry.text||entry.gratitude||entry.highlight).length
 const recordCounts=[
  {name:'Mood records',value:moodEntries.length},
  {name:'Journal entries',value:journalCount},
  {name:'Tracker entries',value:trackerCount},
  {name:'Goal check-ins',value:goalCount},
 ]
 const largestRecordCount=Math.max(1,...recordCounts.map(record=>record.value))
 const radar=recordCounts.map(record=>({s:record.name,v:Math.round(record.value/largestRecordCount*100)}))
 const reflection=`${moodEntries.length} mood entries, ${journalCount} journal entries, ${trackerCount} tracker entries, and ${goalCount} goal check-ins recorded.`
 const pieData=pie.length?pie:[{name:'No data',value:1,color:'#E8E5DD'}]
 return <><div className="section-heading"><div><p className="eyebrow">PATTERNS IN YOUR RECORDS</p><h1>Insights</h1><p>Explore what you have actually logged so far.</p></div></div><div className="insights-grid"><section className="card mood-insight"><div className="card-heading"><div><p className="eyebrow">MOOD CHECK-INS</p><h2>Your recorded moods</h2></div></div><div className="pie-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={pieData} innerRadius={58} outerRadius={82} dataKey="value" paddingAngle={3}>{pieData.map(item=><Cell key={item.name} fill={item.color}/>)}</Pie></PieChart></ResponsiveContainer><div className="pie-center"><strong>{dominant?Math.round(dominant.value/total*100)+'%':'—'}</strong><span>{dominant?.name||'No data'}</span></div></div><div className="pie-legend">{pie.map(item=><span key={item.name}><i style={{background:item.color}}/> {item.name} <b>{Math.round(item.value/total*100)}%</b></span>)}</div></section><section className="card radar-card"><div className="card-heading"><div><p className="eyebrow">RECORDED ACTIVITY</p><h2>Activity mix</h2></div></div><div className="radar-wrap"><ResponsiveContainer width="100%" height="100%"><RadarChart data={radar}><PolarGrid stroke="#E7E4DA"/><PolarAngleAxis dataKey="s" tick={{fill:'#77796F',fontSize:10}}/><Radar dataKey="v" stroke={data.preferences.accent} fill={data.preferences.accent} fillOpacity={.25}/></RadarChart></ResponsiveContainer></div><p className="iq-chart-empty">Relative counts across existing activity records.</p></section><section className="card insight-summary"><Sparkles size={20}/><p className="eyebrow">YOUR RECORDS</p><h2>{dominant?`${dominant.name} is your most recorded mood.`:'Your activity will appear as you add records.'}</h2><p>{reflection}</p><button onClick={()=>setView('My Trackers')}>View trackers <ChevronRight size={15}/></button></section></div></>
}

function Settings({data,setData,resetData,restoreDemoData}:any){
 const updatePrefs=(patch:Partial<Preferences>)=>setData((d:AppData)=>({...d,preferences:{...d.preferences,...patch}}))
 const setMoodColor=(mood:string,color:string)=>setData((d:AppData)=>({...d,preferences:{...d.preferences,moodColors:{...d.preferences.moodColors,[mood]:color}}}))
 const themes=['Ivory','Sage','Lavender','Midnight'] as const
 const originLabel=data.dataOrigin==='demo'?'Demo':data.dataOrigin==='migrated'?'Migrated':data.dataOrigin==='empty'?'Empty':'Personal'
 return <><div className="section-heading"><div><p className="eyebrow">MAKE IT YOURS</p><h1>Settings</h1><p>Your InnerQuest space, tuned to you.</p></div></div><div className="settings-layout">
 <section className="card settings-card"><h2>Profile</h2><div className="setting-row"><div><strong>Name</strong><small>How you appear in InnerQuest</small></div><input aria-label="Profile name" value={data.preferences.name} onChange={e=>updatePrefs({name:e.target.value})}/></div><div className="setting-row"><div><strong>Private data</strong><small>Everything is stored only on this device</small></div><Lock size={18}/></div></section>
 <section className="card settings-card"><h2>Appearance</h2><div className="setting-row theme-row"><div><strong>Theme</strong><small>{data.preferences.theme}</small></div><div className="theme-options">{themes.map(theme=><button key={theme} aria-label={`${theme} theme`} className={data.preferences.theme===theme?'selected':''} onClick={()=>updatePrefs({theme})}>{theme}</button>)}</div></div><div className="setting-row"><div><strong>Accent colour</strong><small>Used throughout the interface</small></div><input aria-label="Accent colour" type="color" value={data.preferences.accent} onChange={e=>updatePrefs({accent:e.target.value})}/></div><div className="setting-row mood-colors"><div><strong>Mood colours</strong><small>Personalise your year in pixels</small></div><div>{Object.entries(data.preferences.moodColors).map(([mood,color])=><label key={mood}>{mood}<input aria-label={`${mood} mood colour`} type="color" value={color as string} onChange={e=>setMoodColor(mood,e.target.value)}/></label>)}</div></div></section>
 <section className="card settings-card"><h2>Data</h2><div className="setting-row"><div><strong>Record source</strong><small>{originLabel} data is active; personal edits retain their own origin labels.</small></div><Lock size={18}/></div><div className="setting-row"><div><strong>Restore demo data</strong><small>Replace active records with the sample experience; keep the Dayfolio backup.</small></div><button onClick={restoreDemoData}><RotateCcw size={15}/> Restore</button></div><div className="setting-row"><div><strong>Clear InnerQuest data</strong><small>Remove active records but keep the Dayfolio backup.</small></div><button onClick={resetData}><Trash2 size={15}/> Clear data</button></div></section></div></>
}

function CreateTrackerModal({close,add,initial}:any){const [name,setName]=useState(initial?.name||'');const [category,setCategory]=useState(initial?.category||'Lifestyle');const [color,setColor]=useState(initial?.color||'#829B83');const [target,setTarget]=useState(initial?.target||1);return <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={close}><motion.div className="modal form-modal" initial={{y:30}} animate={{y:0}} exit={{y:20}} onMouseDown={e=>e.stopPropagation()}><button className="modal-close" onClick={close}><X size={18}/></button><p className="eyebrow">{initial?'EDIT TRACKER':'NEW TRACKER'}</p><h2>{initial?'Update this tracker':'What would you like to notice?'}</h2><label>Tracker name<input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Meditation"/></label><label>Category<select value={category} onChange={e=>setCategory(e.target.value)}><option>Lifestyle</option><option>Health</option><option>Learning</option><option>Food</option></select></label><label>Daily target<input type="number" min="1" value={target} onChange={e=>setTarget(Math.max(1,Number(e.target.value)||1))}/></label><label>Colour<div className="color-row">{['#829B83','#B9A5CC','#E8B9A7','#77A6B6','#F0DFA5'].map(c=><button key={c} type="button" style={{background:c}} className={color===c?'chosen':''} onClick={()=>setColor(c)}/>)}</div></label><button className="primary-button" disabled={!name.trim()} onClick={()=>add({id:initial?.id||'tracker-'+Date.now(),name:name.trim(),category,color,icon:initial?.icon||'heart',target,entries:initial?.entries||{}})}>{initial?'Save changes':'Create tracker'}</button></motion.div></motion.div>}

function CreateGoalModal({close,add,initial}:any){const [title,setTitle]=useState(initial?.title||'');const [category,setCategory]=useState(initial?.category||'Lifestyle');const [target,setTarget]=useState(initial?.target||30);return <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={close}><motion.div className="modal form-modal" initial={{y:30}} animate={{y:0}} exit={{y:20}} onMouseDown={e=>e.stopPropagation()}><button className="modal-close" onClick={close}><X size={18}/></button><p className="eyebrow">{initial?'EDIT CHALLENGE':'NEW CHALLENGE'}</p><h2>{initial?'Refine your intention':'Make room for a new intention.'}</h2><label>Goal title<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Walk after work"/></label><label>Category<select value={category} onChange={e=>setCategory(e.target.value)}><option>Health</option><option>Learning</option><option>Lifestyle</option><option>Savings</option></select></label><label>Duration<select value={target} onChange={e=>setTarget(Number(e.target.value))}><option value={7}>7 days</option><option value={15}>15 days</option><option value={30}>30 days</option><option value={60}>60 days</option><option value={90}>90 days</option></select></label><button className="primary-button" disabled={!title.trim()} onClick={()=>add({id:initial?.id||'goal-'+Date.now(),title:title.trim(),category,target,end:'',points:initial?.points||target*3,completed:initial?.completed||{}})}>{initial?'Save changes':'Create goal'}</button></motion.div></motion.div>}

export default App
