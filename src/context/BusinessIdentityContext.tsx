import { createContext,useContext } from "react";
import type { Organization } from "../types";
export const BusinessIdentityContext=createContext<Organization|null>(null);
export const useBusinessIdentity=()=>useContext(BusinessIdentityContext);
