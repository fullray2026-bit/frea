import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import {createHandler} from './handler.mjs';
Deno.serve(createHandler({env:key=>Deno.env.get(key),clientFactory:createClient,fetcher:fetch}));
