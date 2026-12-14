import { BACKUP_TABLES, BACKUP_VERSION, validateBackupArchive } from './backup_format';
const identifier = (name: string) => `"${name.replace(/"/g,'""')}"`;
const literal = (value: unknown) => value === null || value === undefined ? 'NULL' : typeof value === 'boolean' ? String(value)
 : typeof value === 'number' ? (Number.isFinite(value) ? String(value) : (()=>{throw new Error('Invalid number');})())
 : `'${(typeof value === 'object' ? JSON.stringify(value) : String(value)).replace(/'/g,"''")}'`;
/** Recovery SQL for a separately provisioned, empty project. Caller must restore Auth IDs first. */
export function buildRestoreSql(input: unknown): string {
 const archive=validateBackupArchive(input);
 if(!('format' in archive)||archive.metadata.version!==BACKUP_VERSION) throw new Error('Use a current full archive for recovery.');
 const statements=['BEGIN;',"SET LOCAL search_path='';","SET LOCAL statement_timeout='120s';","SET LOCAL session_replication_role='replica';"];
 // Empty-table guards run before the first INSERT; any later failure rolls the entire restore back.
 for(const {name} of BACKUP_TABLES)statements.push(`DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.${identifier(name)} LIMIT 1) THEN RAISE EXCEPTION 'Restore requires an empty target: ${name}'; END IF; END $$;`);
 for(const {name} of BACKUP_TABLES) {
  for(const row of archive.tables[name] || []) {
   const keys=Object.keys(row);
   if(!keys.length)throw new Error(`Empty row in ${name}`);
   statements.push(`INSERT INTO public.${identifier(name)} (${keys.map(identifier).join(',')}) OVERRIDING SYSTEM VALUE VALUES (${keys.map(key=>literal(row[key])).join(',')});`);
  }
 }
 // Foreign keys were bypassed to support circular references. Recheck every restored table before commit.
 statements.push("SET LOCAL session_replication_role='origin';");
 statements.push(`DO $verify$ DECLARE c record; bad boolean; joined text; present text; pair record; seq text; maximum bigint; BEGIN
 FOR c IN SELECT conrelid,confrelid,conkey,confkey FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace LOOP
   joined:=''; present:='';
   FOR pair IN SELECT s.attname AS source_col,t.attname AS target_col FROM unnest(c.conkey,c.confkey) keys(source_num,target_num)
     JOIN pg_attribute s ON s.attrelid=c.conrelid AND s.attnum=keys.source_num
     JOIN pg_attribute t ON t.attrelid=c.confrelid AND t.attnum=keys.target_num LOOP
     IF joined<>'' THEN joined:=joined||' AND '; present:=present||' AND '; END IF;
     joined:=joined||format('s.%I=t.%I',pair.source_col,pair.target_col);
     present:=present||format('s.%I IS NOT NULL',pair.source_col);
   END LOOP;
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM %s s WHERE %s AND NOT EXISTS(SELECT 1 FROM %s t WHERE %s))',c.conrelid::regclass,present,c.confrelid::regclass,joined) INTO bad;
   IF bad THEN RAISE EXCEPTION 'Restored foreign key failed for %',c.conrelid::regclass; END IF;
 END LOOP;
 FOR c IN SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public' LOOP
   seq:=pg_get_serial_sequence(format('public.%I',c.table_name),c.column_name);
   IF seq IS NOT NULL THEN
     EXECUTE format('SELECT max(%I) FROM public.%I',c.column_name,c.table_name) INTO maximum;
     PERFORM setval(seq::regclass,coalesce(maximum,1),maximum IS NOT NULL);
   END IF;
 END LOOP;
 END $verify$;`);
 statements.push('COMMIT;');
 return statements.join('\n');
}
