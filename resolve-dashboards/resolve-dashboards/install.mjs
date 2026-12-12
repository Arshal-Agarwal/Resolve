import {readFileSync,existsSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs'
import {dirname,resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
const kit=dirname(fileURLToPath(import.meta.url))
let candidate=kit
let root
while(true){
 const possible=resolve(candidate,'resolve-web/src')
 if(existsSync(join(possible,'components/Shell.tsx'))){
  root=possible
  break
 }
 const parent=dirname(candidate)
 if(parent===candidate) throw Error('Could not locate resolve-web beside the dashboard kit.')
 candidate=parent
}
const read=f=>readFileSync(f,'utf8')
const shell=join(root,'components/Shell.tsx')
const old=read(shell)
const updates=new Map()
for(const folder of ['features/operations','routes']){
 for(const name of readdirSync(join(kit,'src',folder))){
 const path=join(root,folder,name),content=read(join(kit,'src',folder,name))
 if(existsSync(path)){
 if(read(path).replaceAll('\r\n','\n')!==content.replaceAll('\r\n','\n'))throw Error('Merge manually, existing file differs: '+path)
 }else updates.set(path,content)
 }
}
const anchor='<NavGroup label="Operations">'
if(!old.includes('Resolve dashboards')){
 if(old.split(anchor).length!==2||!old.includes('const { currentUser, hasPermission, canAccessCase } = useAuthorization();'))throw Error('Shell changed. Merge navigation manually.')
 const next=old.replace('const { currentUser, hasPermission, canAccessCase } = useAuthorization();','const { currentUser, hasPermission, canAccessCase, hasRole } = useAuthorization();').replace(anchor,`{((hasRole("role-platform-admin") && hasPermission("dashboard.view")) ||
          ((hasRole("role-security-analyst") || hasRole("role-platform-admin")) &&
            hasPermission("audit.view"))) && (
          <NavGroup label="Resolve dashboards">
            {hasRole("role-platform-admin") && hasPermission("dashboard.view") && (
              <NavItem to="/admin" label="Platform administration" icon={<Building2 />} />
            )}
            {(hasRole("role-security-analyst") || hasRole("role-platform-admin")) &&
              hasPermission("audit.view") && (
                <NavItem to="/soc" label="Security operations" icon={<ShieldCheck />} />
              )}
            {hasRole("role-platform-admin") && hasPermission("dashboard.view") && (
              <NavItem to="/health" label="Service health" icon={<Activity />} />
            )}
          </NavGroup>
        )}
        ${anchor}`)
 updates.set(shell,next)
}
for(const [file,content] of updates){
 console.log(file)
 if(!process.argv.includes('--check')){mkdirSync(dirname(file),{recursive:true});writeFileSync(file,content)}
}
console.log(updates.size,'changes',process.argv.includes('--check')?'planned':'applied')
