import base64,glob,os,sys
root=os.path.dirname(os.path.abspath(__file__))
font=base64.b64encode(open(f'{root}/src/onest.woff2','rb').read()).decode()
css=open(f'{root}/src/css/app.css').read().replace('FONT_ONEST','data:font/woff2;base64,'+font)
js='\n'.join(open(f).read() for f in sorted(glob.glob(f'{root}/src/js/*.js')))
hot="""<script type="module">const h=self.claude?.hot,$=i=>document.getElementById(i),v=e=>/checkbox|radio/.test(e.type)?e.checked:e.value,was={},t={},L=new Promise(r=>addEventListener('DOMContentLoaded',r)).then(()=>document.querySelectorAll('input,textarea,select').forEach(e=>{if(/^[cr]|-o/.test(e.type)||!/[^a-z](file|select-m.*|pass(wd|words?|code|phrase|port)?|pwd|[a-z]*(secret|token)|(api|private)[\\W_]*keys?|cc(n.*)?|(credit|debit)?card(n.*)?|cv[vc]|security[\\W_]*(code|num.*)|ssn|iban|pin(code)?|t?otp|(account|routing)[\\W_]*n(um(ber)?|o)|one-time)[^a-z]/i.test(['',e.type,e.id,e.name,e.autocomplete,e.ariaLabel,e.placeholder,e.labels?.[0]?.textContent,''].join().replace(/[A-Z]+/g,c=>' '+c)))was[e.id]=v(e)}));let n=0;for(const x of['keydown','pointerdown'])addEventListener(x,e=>e.isTrusted&&(n=0),true);addEventListener('input',e=>{t[e.target.id]=1;h?.snapshot(()=>({_:Object.keys(t).filter(i=>i in was&&$(i)).map(i=>[i,was[i],v($(i))]),n:n+1}))},true);h?.ready(async d=>{await L;if((n=d.n|0)<9)d._?.forEach(([i,a,b])=>{const e=$(i),c=e&&v(e);if(e&&was[i]===a&&c!==b)if(b===!!b)e.click();else if(e.value=b,e.value!==b)e.value=c;else for(const x of['input','change'])e.dispatchEvent(new Event(x,{bubbles:true}))})})</script>"""
html=f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Shop Pro</title>
<meta name="claude:search" content="Shop Pro is a working prototype of a bookkeeping app for a solo shop owner. You record sales, expenses and payments in a quick entry form while a double-entry ledger, journal, chart of accounts, receivables, payables, profit account and balance sheet update behind it. It looks like a calm modern finance app in green, with light and dark themes. Similar to a small-business accounting or khata app.">
<meta name="theme-color" content="#1d6b4e">
<script>try{{const t=localStorage.getItem('shoppro.theme')||'system';document.documentElement.dataset.theme=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t}}catch(e){{}}</script>
<style>
{css}
</style>
</head>
<body>
<div class="boot"><span class="wm">Shop<span>Pro</span><b>.</b></span></div>
<script>
{js}
</script>
{hot}
</body>
</html>"""
open(f'{root}/dist/index.html','w').write(html)
print('built',len(html)//1024,'KB')
