import { useEffect, useState } from 'react';
import { supabase, type Card, type Profile, type CardActivity } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/Avatar';
import {
  X,
  Trash2,
  AlignLeft,
  User as UserIcon,
  Calendar,
  Activity,
  Send,
  Loader2,
} from 'lucide-react';

type Props = {
  card: Card;
  boardId: string;
  members: (Profile & { role: string })[];
  isAdmin: boolean;
  onClose: () => void;
};

export function CardDrawer({ card, boardId, members, isAdmin, onClose }: Props) {
  const { profile, user } = useAuth();
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const [activities, setActivities] = useState<CardActivity[]>([]);
  const [newComment, setNewComment] = useState('');
  const [profilesMap, setProfilesMap] = useState<Record<string, Profile>>({});
  const [savingDesc, setSavingDesc] = useState(false);
  const [loadingActivities, setLoadingActivities] = useState(true);

  useEffect(() => {
    const map: Record<string, Profile> = {};
    for (const m of members) map[m.id] = m;
    setProfilesMap(map);
  }, [members]);

  const loadActivities = async () => {
    const { data } = await supabase
      .from('card_activities')
      .select('*')
      .eq('card_id', card.id)
      .order('created_at', { ascending: true });
    setActivities((data as CardActivity[]) ?? []);
    setLoadingActivities(false);
  };

  useEffect(() => {
    loadActivities();
    const channel = supabase
      .channel(`card:${card.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'card_activities', filter: `card_id=eq.${card.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setActivities((prev) => {
              if (prev.some((a) => a.id === (payload.new as CardActivity).id)) return prev;
              return [...prev, payload.new as CardActivity];
            });
          }
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [card.id]);

  const saveTitle = async () => {
    if (!title.trim() || title === card.title) return;
    await supabase.from('cards').update({ title: title.trim() }).eq('id', card.id);
    await logActivity('updated', `renamed card to "${title.trim()}"`);
  };

  const saveDescription = async () => {
    if (description === card.description) return;
    setSavingDesc(true);
    await supabase.from('cards').update({ description }).eq('id', card.id);
    await logActivity('updated', 'edited the description');
    setSavingDesc(false);
  };

  const assignUser = async (userId: string | null) => {
    await supabase.from('cards').update({ assignee_id: userId }).eq('id', card.id);
    const member = members.find((m) => m.id === userId);
    await logActivity(
      'assigned',
      userId ? `assigned to ${member?.display_name ?? 'a member'}` : 'unassigned the card'
    );
  };

  const logActivity = async (action: string, content: string) => {
    if (!user) return;
    await supabase.from('card_activities').insert({
      card_id: card.id,
      user_id: user.id,
      action,
      content,
    });
  };

  const addComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim() || !user) return;
    const { data } = await supabase
      .from('card_activities')
      .insert({ card_id: card.id, user_id: user.id, action: 'commented', content: newComment.trim() })
      .select()
      .single();
    if (data) setActivities([...activities, data as CardActivity]);
    setNewComment('');
  };

  const deleteCard = async () => {
    if (!confirm('Delete this card?')) return;
    await supabase.from('cards').delete().eq('id', card.id);
    onClose();
  };

  const assignee = members.find((m) => m.id === card.assignee_id);
  const creator = profilesMap[card.created_by];

  return (
    <div className="fixed inset-0 z-40 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-md bg-white h-full shadow-2xl overflow-y-auto animate-[slideIn_0.2s_ease-out]"
        onClick={(e) => e.stopPropagation()}
        style={{ animationName: 'slideIn' }}
      >
        <style>{`@keyframes slideIn { from { transform: translateX(100%); } to { transform: translateX(0); } }`}</style>

        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between z-10">
          <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">Card</span>
          <div className="flex items-center gap-1">
            {isAdmin && (
              <button
                onClick={deleteCard}
                className="p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors"
                title="Delete card"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* Title */}
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={saveTitle}
            className="text-lg font-bold text-slate-900 w-full bg-transparent border-b-2 border-transparent hover:border-slate-200 focus:border-emerald-500 focus:outline-none transition-colors py-1"
          />

          {/* Meta */}
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <label className="text-xs text-slate-400 font-medium block mb-1.5">Assignee</label>
              <div className="relative group">
                <div className="flex items-center gap-2 bg-slate-50 rounded-lg px-2.5 py-2 cursor-pointer hover:bg-slate-100 transition-colors">
                  {assignee ? (
                    <>
                      <Avatar profile={assignee} size="xs" />
                      <span className="text-sm text-slate-700 truncate flex-1">
                        {assignee.display_name}
                      </span>
                    </>
                  ) : (
                    <>
                      <UserIcon className="w-4 h-4 text-slate-400" />
                      <span className="text-sm text-slate-400 flex-1">Unassigned</span>
                    </>
                  )}
                </div>
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg hidden group-hover:block z-10 max-h-48 overflow-y-auto">
                  <button
                    onClick={() => assignUser(null)}
                    className="w-full text-left px-2.5 py-1.5 text-sm text-slate-500 hover:bg-slate-50 flex items-center gap-2"
                  >
                    <UserIcon className="w-4 h-4" /> Unassigned
                  </button>
                  {members.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => assignUser(m.id)}
                      className="w-full text-left px-2.5 py-1.5 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                    >
                      <Avatar profile={m} size="xs" />
                      <span className="truncate">{m.display_name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div>
              <label className="text-xs text-slate-400 font-medium block mb-1.5">Created by</label>
              <div className="flex items-center gap-2 bg-slate-50 rounded-lg px-2.5 py-2">
                {creator && <Avatar profile={creator} size="xs" />}
                <span className="text-sm text-slate-700 truncate">
                  {creator?.display_name ?? 'Unknown'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Calendar className="w-3.5 h-3.5" />
            Created {new Date(card.created_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}
          </div>

          {/* Description */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <AlignLeft className="w-4 h-4 text-slate-400" />
              <h3 className="text-sm font-semibold text-slate-700">Description</h3>
              {savingDesc && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
            </div>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={saveDescription}
              placeholder="Add a more detailed description..."
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-sm text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500/50 focus:bg-white transition-all resize-none"
              rows={4}
            />
          </div>

          {/* Activity */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Activity className="w-4 h-4 text-slate-400" />
              <h3 className="text-sm font-semibold text-slate-700">Activity</h3>
            </div>

            {/* Comment box */}
            <form onSubmit={addComment} className="mb-4">
              <div className="flex gap-2">
                <Avatar profile={profile} size="sm" />
                <div className="flex-1 relative">
                  <input
                    type="text"
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Write a comment..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-3 pr-9 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500/50 focus:bg-white transition-all"
                  />
                  <button
                    type="submit"
                    disabled={!newComment.trim()}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-emerald-600 disabled:opacity-30 p-1"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </form>

            {/* Activity list */}
            <div className="space-y-3">
              {loadingActivities ? (
                <div className="flex justify-center py-4">
                  <Loader2 className="w-5 h-5 animate-spin text-slate-300" />
                </div>
              ) : activities.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-4">No activity yet.</p>
              ) : (
                activities.map((act) => {
                  const actUser = profilesMap[act.user_id];
                  const isComment = act.action === 'commented';
                  return (
                    <div key={act.id} className="flex gap-2.5">
                      <Avatar profile={actUser ?? null} size="sm" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-sm font-medium text-slate-700">
                            {actUser?.display_name ?? 'Someone'}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {new Date(act.created_at).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        {isComment ? (
                          <p className="text-sm text-slate-600 bg-slate-50 rounded-lg px-3 py-2 mt-1">
                            {act.content}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-500 mt-0.5">{act.content}</p>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
