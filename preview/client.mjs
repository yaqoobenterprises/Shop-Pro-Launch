import { rpc } from './database.mjs';
const client={rpc};
export const getSupabaseClient=()=>client;
export const isSupabaseConfigured=()=>false;
export const hasActiveSupabaseSession=async()=>false;
export const hasConfiguredCloudSession=async()=>false;
export const normalizeSupabaseUrl=value=>value?.trim()||'';
export const getSupabaseConfig=()=>({url:'',anonKey:''});
export const formatSupabaseError=error=>error instanceof Error?error.message:'Unavailable in sample preview';
export class SupabaseSessionRequiredError extends Error {}
