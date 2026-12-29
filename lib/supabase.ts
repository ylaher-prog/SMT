/// <reference types="vite/client" />
import { createClient } from '@supabase/supabase-js';
import { projectUrl, publishableKey } from '../utils/smtProject';

export const supabase = createClient(projectUrl, publishableKey);
