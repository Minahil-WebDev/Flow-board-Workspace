import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  realtime: {
    params: { eventsPerSecond: 20 },
  },
});

export type Profile = {
  id: string;
  email: string;
  display_name: string;
  avatar_color: string;
  created_at: string;
};

export type Board = {
  id: string;
  title: string;
  description: string;
  owner_id: string;
  created_at: string;
};

export type BoardMember = {
  board_id: string;
  user_id: string;
  role: 'admin' | 'member' | 'guest';
  created_at: string;
};

export type Column = {
  id: string;
  board_id: string;
  title: string;
  position: number;
  created_at: string;
};

export type Card = {
  id: string;
  column_id: string;
  title: string;
  description: string;
  position: number;
  assignee_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type CardActivity = {
  id: string;
  card_id: string;
  user_id: string;
  action: string;
  content: string;
  created_at: string;
};

export type BoardWithMembers = Board & {
  member_count?: number;
  card_count?: number;
};

export type ColumnWithCards = Column & {
  cards: Card[];
};
