import { useEffect, useState, useCallback } from 'react';
import { supabase, type Board } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/Avatar';
import {
  KanbanSquare,
  Plus,
  LogOut,
  LayoutGrid,
  Users,
  Calendar,
  Trash2,
  Loader2,
  X,
} from 'lucide-react';

type Props = {
  onOpenBoard: (boardId: string) => void;
};

export function Dashboard({ onOpenBoard }: Props) {
  const { profile, user, signOut } = useAuth();
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [memberCounts, setMemberCounts] = useState<Record<string, number>>({});

  const loadBoards = useCallback(async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from('boards')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      console.error('loadBoards error', error);
      setLoading(false);
      return;
    }
    setBoards(data as Board[]);

    if (data && data.length > 0) {
      const counts: Record<string, number> = {};
      const { data: members } = await supabase
        .from('board_members')
        .select('board_id, user_id')
        .in(
          'board_id',
          data.map((b) => b.id)
        );
      if (members) {
        for (const m of members) {
          counts[m.board_id] = (counts[m.board_id] ?? 0) + 1;
        }
      }
      setMemberCounts(counts);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    loadBoards();
  }, [loadBoards]);

  const createBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !user) return;
    setCreating(true);
    const { data, error } = await supabase
      .from('boards')
      .insert({ title: newTitle.trim(), description: newDesc.trim() })
      .select()
      .single();
    if (!error && data) {
      setBoards([data as Board, ...boards]);
      setMemberCounts({ ...memberCounts, [data.id]: 1 });
      setShowCreate(false);
      setNewTitle('');
      setNewDesc('');
    }
    setCreating(false);
  };

  const deleteBoard = async (boardId: string) => {
    if (!confirm('Delete this board and all its content? This cannot be undone.')) return;
    setBoards(boards.filter((b) => b.id !== boardId));
    await supabase.from('boards').delete().eq('id', boardId);
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-emerald-400 to-sky-500 flex items-center justify-center shadow-sm">
              <KanbanSquare className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="font-bold text-slate-900 text-lg leading-none">Flowboard</h1>
              <span className="text-[11px] text-slate-500">Collaborative workspace</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 text-sm">
              <span className="text-slate-500">Signed in as</span>
              <span className="font-medium text-slate-700">{profile?.display_name}</span>
            </div>
            <Avatar profile={profile} size="sm" />
            <button
              onClick={() => signOut()}
              className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Your Boards</h2>
            <p className="text-slate-500 text-sm mt-0.5">
              Create and manage your collaborative project boards.
            </p>
          </div>
          <button
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 bg-slate-900 text-white text-sm font-medium px-4 py-2.5 rounded-lg hover:bg-slate-800 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            New Board
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : boards.length === 0 ? (
          <div className="text-center py-20">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-slate-100 mb-4">
              <LayoutGrid className="w-8 h-8 text-slate-400" />
            </div>
            <h3 className="font-semibold text-slate-700 text-lg">No boards yet</h3>
            <p className="text-slate-500 text-sm mt-1 mb-4">
              Create your first board to start collaborating.
            </p>
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-2 bg-slate-900 text-white text-sm font-medium px-4 py-2.5 rounded-lg hover:bg-slate-800 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Create Board
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {boards.map((board) => (
              <div
                key={board.id}
                className="group bg-white rounded-xl border border-slate-200 p-5 hover:shadow-lg hover:border-slate-300 transition-all cursor-pointer relative overflow-hidden"
                onClick={() => onOpenBoard(board.id)}
              >
                <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-emerald-400 to-sky-500 opacity-80" />
                <div className="flex items-start justify-between mb-3">
                  <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-emerald-100 to-sky-100 flex items-center justify-center">
                    <LayoutGrid className="w-5 h-5 text-emerald-600" />
                  </div>
                  {board.owner_id === user?.id && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteBoard(board.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-md transition-all"
                      title="Delete board"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <h3 className="font-semibold text-slate-900 text-base mb-1 line-clamp-1">
                  {board.title}
                </h3>
                <p className="text-sm text-slate-500 line-clamp-2 min-h-[2.5rem]">
                  {board.description || 'No description'}
                </p>
                <div className="flex items-center gap-4 mt-4 text-xs text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    {memberCounts[board.id] ?? 1} member{(memberCounts[board.id] ?? 1) !== 1 ? 's' : ''}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    {new Date(board.created_at).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Create board modal */}
      {showCreate && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={() => setShowCreate(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-slate-900 text-lg">Create New Board</h3>
              <button
                onClick={() => setShowCreate(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={createBoard} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Title</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition-all"
                  placeholder="Product Launch Q1"
                  autoFocus
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Description (optional)
                </label>
                <textarea
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition-all resize-none"
                  rows={3}
                  placeholder="Track all tasks for the upcoming launch..."
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="flex-1 border border-slate-300 text-slate-700 font-medium py-2.5 rounded-lg hover:bg-slate-50 transition-colors text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !newTitle.trim()}
                  className="flex-1 bg-slate-900 text-white font-medium py-2.5 rounded-lg hover:bg-slate-800 transition-colors text-sm disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  Create
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
