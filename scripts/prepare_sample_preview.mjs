import { readFile, writeFile, mkdir, readdir, cp } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { previewHeaders } from '../preview/headers.mjs';
function command(tool,args){const r=spawnSync(tool,args,{encoding:'utf8',windowsHide:true,maxBuffer:4*1024*1024});if(r.status!==0)throw new Error(`${tool} could not verify preview source.`);return r.stdout.trim();}
try{
  if(command('git',['status','--porcelain']))throw new Error('Commit the preview source before preparing a deployment.');
  const commit=command('git',['rev-parse','HEAD']);
  const checks=JSON.parse(command('gh',['api',`repos/yaqoobenterprises/Shop-Pro-Launch/commits/${commit}/check-runs`])).check_runs;
  for(const name of ['Verify application','Verify isolated Auth and accounting'])if(!checks.some(c=>c.name===name&&c.head_sha===commit&&c.app?.id===15368&&c.conclusion==='success'))throw new Error(`The exact preview source must pass ${name}.`);
  const target=JSON.parse(await readFile('preview/target.json','utf8'));
  if(target.projectId!=='prj_sR8e1rViSTK5GhMnUzvf3qXtaopZ'||target.orgId!=='team_4hXmcf8Pp025mdnXFoF1pwa9')throw new Error('Preview must use the dedicated sample project.');
  const source=resolve('backups/interactive-preview/static'),directory=resolve('backups',`preview-deployment-${commit.slice(0,12)}`),files=[];
  async function inventory(path,prefix=''){
    for(const entry of await readdir(path,{withFileTypes:true})){
      if(entry.isSymbolicLink())throw new Error('Linked build assets are not allowed.');
      const name=prefix+entry.name;
      if(entry.isDirectory())await inventory(join(path,entry.name),name+'/');
      else{
        if(/(^|\/)(?:\.env|api\/|functions\/)/.test(name))throw new Error('A server or environment file entered the static preview.');
        const bytes=await readFile(join(path,entry.name));
        if(name.endsWith('.js')&&/xarbzazjzcaezcpstiga|ienwbrrzsutbispaiymi|sb_secret_|-----BEGIN OPENSSH PRIVATE KEY-----/.test(bytes.toString('utf8')))throw new Error('A live-project reference or private key entered the preview.');
        files.push({name,sha256:createHash('sha256').update(bytes).digest('hex')});
      }
    }
  }
  await inventory(source);await mkdir(directory);await mkdir(join(directory,'.vercel','output'),{recursive:true});
  await cp(source,join(directory,'.vercel','output','static'),{recursive:true});
  await writeFile(join(directory,'.vercel','project.json'),JSON.stringify({projectId:target.projectId,orgId:target.orgId,projectName:target.projectName}));
  const headers={...previewHeaders};delete headers['Cache-Control'];
  await writeFile(join(directory,'.vercel','output','config.json'),JSON.stringify({version:3,routes:[{src:'/(.*)',headers,continue:true},{src:'/(?:|index.html)',headers:{'Cache-Control':'no-store'},continue:true},{src:'/(?:assets|db)/(.*)',headers:{'Cache-Control':'public,max-age=31536000,immutable'},continue:true},{handle:'filesystem'},{src:'/(.*)',status:404}]}));
  await writeFile(join(directory,'preview-manifest.json'),JSON.stringify({commit,target,kind:'STATIC_SAMPLE_PREVIEW',database:'BROWSER_MEMORY_ONLY',serverFunctions:0,files},null,2));
  console.log(`Prepared ${directory}. Only synthetic static assets are staged; nothing was deployed.`);
}catch(error){console.error(error instanceof Error?error.message:'Could not prepare the sample preview.');process.exitCode=1;}
