import { rpc } from './database.mjs';
const client={rpc};
export const getSupabaseClient=()=>client;
