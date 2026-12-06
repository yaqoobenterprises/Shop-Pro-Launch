import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { financeLinks } from './businessSections';

export function FinancePageSearch() {
  const { setCurrentView, isCommandPaletteOpen, setIsCommandPaletteOpen } = useApp();
  const { user } = useAuth();
  const [query,setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null), results = useRef<HTMLDivElement>(null);
  const links = financeLinks(user?.role).filter(link => `${link.label} ${link.description}`.toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(()=>{if(isCommandPaletteOpen){input.current?.focus();setIsCommandPaletteOpen(false);}},[isCommandPaletteOpen,setIsCommandPaletteOpen]);
  function clear(){setQuery('');input.current?.focus();}
  return <div className="sp-workspace-search"><form role="search" className="sp-search-field" onSubmit={event=>{event.preventDefault();results.current?.querySelector('button')?.focus();}}><Search size={18} aria-hidden="true"/><input ref={input} type="search" aria-label="Search workspace" aria-controls={query.trim()?'finance-search-results':undefined} placeholder="Go to a page…" value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();clear();}if(event.key==='ArrowDown'){event.preventDefault();results.current?.querySelector('button')?.focus();}}}/>{query&&<button type="button" className="icon-button" aria-label="Clear search" onClick={clear}><X size={16}/></button>}</form>{query.trim()&&<div ref={results} className="sp-search-results" id="finance-search-results" role="region" aria-label="Page search results" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();clear();}if(['ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();const buttons=[...event.currentTarget.querySelectorAll('button')],index=buttons.indexOf(document.activeElement as HTMLButtonElement);buttons[(index+(event.key==='ArrowDown'?1:buttons.length-1))%buttons.length]?.focus();}}}><div className="sp-search-pages">{links.map(({tab,label,icon:Icon})=><button key={tab} type="button" onClick={()=>{setQuery('');setCurrentView('books',tab);}}><Icon size={17}/>{label}</button>)}</div>{!links.length&&<p role="status">No matching page. Try inventory, customers or payments.</p>}</div>}</div>;
}
