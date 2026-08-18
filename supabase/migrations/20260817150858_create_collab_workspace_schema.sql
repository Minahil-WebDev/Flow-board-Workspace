/*
# Collaborative Workspace Schema

## Overview
A Trello + Notion style collaborative project management platform with
real-time boards, columns (lists), and cards. Multi-user with role-based
access control (Admin, Member, Guest) and Supabase Auth.

## New Tables
1. `profiles` — extends auth.users with display name + avatar color.
   - id (uuid, PK, references auth.users)
   - email (text)
   - display_name (text)
   - avatar_color (text) — hex color for avatar
   - created_at (timestamptz)

2. `boards` — top-level project boards.
   - id (uuid PK)
   - title (text)
   - description (text)
   - owner_id (uuid, references auth.users, default auth.uid())
   - created_at (timestamptz)

3. `board_members` — membership + role per board.
   - board_id (uuid FK)
   - user_id (uuid FK)
   - role (text: 'admin' | 'member' | 'guest')
   - created_at (timestamptz)
   - PK (board_id, user_id)

4. `columns` — lists within a board.
   - id (uuid PK)
   - board_id (uuid FK)
   - title (text)
   - position (double precision, for ordering)
   - created_at (timestamptz)

5. `cards` — tasks within a column.
   - id (uuid PK)
   - column_id (uuid FK)
   - title (text)
   - description (text)
   - position (double precision)
   - assignee_id (uuid, nullable, references auth.users)
   - created_by (uuid, references auth.users, default auth.uid())
   - created_at (timestamptz)
   - updated_at (timestamptz)

6. `card_activities` — audit log of actions on cards.
   - id (uuid PK)
   - card_id (uuid FK)
   - user_id (uuid, default auth.uid())
   - action (text)
   - content (text)
   - created_at (timestamptz)

## Helper Function
- `board_member_role(board_uuid)` — SECURITY DEFINER function returning
  the calling user's role on a board ('admin'/'member'/'guest') or NULL.
  Also returns 'admin' implicitly for the board owner.

## Security (RLS)
- profiles: each user reads/updates own row; all authenticated can read (to see members).
- boards: owner + members can read; owner can insert/update/delete.
- board_members: members can read; board owner + admins can insert/update/delete.
- columns: board members can read; owner + admins can insert/update/delete.
- cards: board members can read + insert + update; owner + admins can delete.
- card_activities: board members can read + insert.

## Notes
- Real-time cursors use Supabase Realtime broadcast channels (no table needed).
- Triggers auto-create a profile row on signup and a board_member row on board insert.
*/

-- ---------- PROFILES ----------
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  display_name text NOT NULL DEFAULT 'Anonymous',
  avatar_color text NOT NULL DEFAULT '#6366f1',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_read_all" ON profiles;
CREATE POLICY "profiles_read_all" ON profiles FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "profiles_update_own" ON profiles;
CREATE POLICY "profiles_update_own" ON profiles FOR UPDATE
  TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_insert_own" ON profiles;
CREATE POLICY "profiles_insert_own" ON profiles FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = id);

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (NEW.id, COALESCE(NEW.email, ''), COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ---------- BOARDS ----------
CREATE TABLE IF NOT EXISTS boards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE boards ENABLE ROW LEVEL SECURITY;

-- ---------- BOARD_MEMBERS ----------
CREATE TABLE IF NOT EXISTS board_members (
  board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member','guest')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);
ALTER TABLE board_members ENABLE ROW LEVEL SECURITY;

-- Helper: role of current user on a board (owner counts as admin)
CREATE OR REPLACE FUNCTION public.board_member_role(p_board uuid)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.boards b WHERE b.id = p_board AND b.owner_id = auth.uid()) THEN 'admin'
    ELSE (SELECT role FROM public.board_members bm WHERE bm.board_id = p_board AND bm.user_id = auth.uid())
  END;
$$;

-- Auto-add owner as admin member on board insert
CREATE OR REPLACE FUNCTION public.handle_new_board()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.board_members (board_id, user_id, role)
  VALUES (NEW.id, NEW.owner_id, 'admin')
  ON CONFLICT (board_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_board_created ON boards;
CREATE TRIGGER on_board_created
  AFTER INSERT ON boards
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_board();

-- Board policies
DROP POLICY IF EXISTS "boards_select_member" ON boards;
CREATE POLICY "boards_select_member" ON boards FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid() OR EXISTS (
    SELECT 1 FROM board_members bm WHERE bm.board_id = boards.id AND bm.user_id = auth.uid()
  ));

DROP POLICY IF EXISTS "boards_insert_own" ON boards;
CREATE POLICY "boards_insert_own" ON boards FOR INSERT
  TO authenticated WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "boards_update_owner" ON boards;
CREATE POLICY "boards_update_owner" ON boards FOR UPDATE
  TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "boards_delete_owner" ON boards;
CREATE POLICY "boards_delete_owner" ON boards FOR DELETE
  TO authenticated USING (owner_id = auth.uid());

-- Board_members policies
DROP POLICY IF EXISTS "members_select_board" ON board_members;
CREATE POLICY "members_select_board" ON board_members FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM board_members bm
    WHERE bm.board_id = board_members.board_id AND bm.user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM boards b WHERE b.id = board_members.board_id AND b.owner_id = auth.uid()
  ));

DROP POLICY IF EXISTS "members_insert_admin" ON board_members;
CREATE POLICY "members_insert_admin" ON board_members FOR INSERT
  TO authenticated
  WITH CHECK (public.board_member_role(board_id) = 'admin');

DROP POLICY IF EXISTS "members_update_admin" ON board_members;
CREATE POLICY "members_update_admin" ON board_members FOR UPDATE
  TO authenticated
  USING (public.board_member_role(board_id) = 'admin')
  WITH CHECK (public.board_member_role(board_id) = 'admin');

DROP POLICY IF EXISTS "members_delete_admin" ON board_members;
CREATE POLICY "members_delete_admin" ON board_members FOR DELETE
  TO authenticated USING (public.board_member_role(board_id) = 'admin');

-- ---------- COLUMNS ----------
CREATE TABLE IF NOT EXISTS columns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title text NOT NULL,
  position double precision NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE columns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "columns_select_member" ON columns;
CREATE POLICY "columns_select_member" ON columns FOR SELECT
  TO authenticated
  USING (public.board_member_role(board_id) IS NOT NULL);

DROP POLICY IF EXISTS "columns_insert_admin" ON columns;
CREATE POLICY "columns_insert_admin" ON columns FOR INSERT
  TO authenticated WITH CHECK (public.board_member_role(board_id) = 'admin');

DROP POLICY IF EXISTS "columns_update_admin" ON columns;
CREATE POLICY "columns_update_admin" ON columns FOR UPDATE
  TO authenticated
  USING (public.board_member_role(board_id) = 'admin')
  WITH CHECK (public.board_member_role(board_id) = 'admin');

DROP POLICY IF EXISTS "columns_delete_admin" ON columns;
CREATE POLICY "columns_delete_admin" ON columns FOR DELETE
  TO authenticated USING (public.board_member_role(board_id) = 'admin');

-- ---------- CARDS ----------
CREATE TABLE IF NOT EXISTS cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  column_id uuid NOT NULL REFERENCES columns(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  position double precision NOT NULL DEFAULT 0,
  assignee_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE cards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cards_select_member" ON cards;
CREATE POLICY "cards_select_member" ON cards FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM columns c WHERE c.id = cards.column_id
    AND public.board_member_role(c.board_id) IS NOT NULL
  ));

DROP POLICY IF EXISTS "cards_insert_member" ON cards;
CREATE POLICY "cards_insert_member" ON cards FOR INSERT
  TO authenticated WITH CHECK (EXISTS (
    SELECT 1 FROM columns c WHERE c.id = cards.column_id
    AND public.board_member_role(c.board_id) IS NOT NULL
  ));

DROP POLICY IF EXISTS "cards_update_member" ON cards;
CREATE POLICY "cards_update_member" ON cards FOR UPDATE
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM columns c WHERE c.id = cards.column_id
    AND public.board_member_role(c.board_id) IS NOT NULL
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM columns c WHERE c.id = cards.column_id
    AND public.board_member_role(c.board_id) IS NOT NULL
  ));

DROP POLICY IF EXISTS "cards_delete_admin" ON cards;
CREATE POLICY "cards_delete_admin" ON cards FOR DELETE
  TO authenticated USING (EXISTS (
    SELECT 1 FROM columns c WHERE c.id = cards.column_id
    AND public.board_member_role(c.board_id) = 'admin'
  ));

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION public.handle_card_updated()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_card_update ON cards;
CREATE TRIGGER on_card_update
  BEFORE UPDATE ON cards
  FOR EACH ROW EXECUTE FUNCTION public.handle_card_updated();

-- ---------- CARD_ACTIVITIES ----------
CREATE TABLE IF NOT EXISTS card_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id uuid NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL,
  content text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE card_activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "activities_select_member" ON card_activities;
CREATE POLICY "activities_select_member" ON card_activities FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM cards ca
    JOIN columns c ON c.id = ca.column_id
    WHERE ca.id = card_activities.card_id
    AND public.board_member_role(c.board_id) IS NOT NULL
  ));

DROP POLICY IF EXISTS "activities_insert_member" ON card_activities;
CREATE POLICY "activities_insert_member" ON card_activities FOR INSERT
  TO authenticated WITH CHECK (EXISTS (
    SELECT 1 FROM cards ca
    JOIN columns c ON c.id = ca.column_id
    WHERE ca.id = card_activities.card_id
    AND public.board_member_role(c.board_id) IS NOT NULL
  ));

-- ---------- INDEXES ----------
CREATE INDEX IF NOT EXISTS idx_columns_board ON columns(board_id);
CREATE INDEX IF NOT EXISTS idx_cards_column ON cards(column_id);
CREATE INDEX IF NOT EXISTS idx_cards_assignee ON cards(assignee_id);
CREATE INDEX IF NOT EXISTS idx_card_activities_card ON card_activities(card_id);
CREATE INDEX IF NOT EXISTS idx_board_members_user ON board_members(user_id);
CREATE INDEX IF NOT EXISTS idx_board_members_board ON board_members(board_id);

-- Enable realtime publication for these tables
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.boards;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.columns;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.cards;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.board_members;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.card_activities;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
