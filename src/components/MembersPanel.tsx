import { useState } from 'react';
import { supabase, type Profile } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/Avatar';
import { X, UserPlus, Crown, Shield, User as UserIcon, Eye, Loader2, Mail } from 'lucide-react';

type Props = {
  boardId: string;
  ownerId: string;
  members: (Profile & { role: string })[];
  isAdmin: boolean;
  onClose: () => void;
};

const ROLE_ICONS: Record<string, typeof Shield> = {
  admin: Shield,
  member: UserIcon,
  guest: Eye,
};

export function MembersPanel({ boardId, ownerId, members, isAdmin, onClose }: Props) {
  const { user } = useAuth();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'member' | 'guest'>('member');
  const [inviting, setInviting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!email.trim()) return;
    setInviting(true);

    // Find user by email
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('email', email.trim().toLowerCase())
      .maybeSingle();

    if (!profile) {
      setError('No user found with that email. They must sign up first.');
      setInviting(false);
      return;
    }

    if (members.some((m) => m.id === (profile as Profile).id)) {
      setError('This user is already a member.');
      setInviting(false);
      return;
    }

    const { error: insertError } = await supabase
      .from('board_members')
      .insert({ board_id: boardId, user_id: (profile as Profile).id, role });

    if (insertError) {
      setError(insertError.message);
    } else {
      setSuccess(`${(profile as Profile).display_name} added as ${role}.`);
      setEmail('');
    }
    setInviting(false);
  };

  const changeRole = async (userId: string, newRole: 'admin' | 'member' | 'guest') => {
    if (userId === ownerId) return;
    await supabase
      .from('board_members')
      .update({ role: newRole })
      .eq('board_id', boardId)
      .eq('user_id', userId);
  };

  const removeMember = async (userId: string) => {
    if (userId === ownerId) return;
    if (!confirm('Remove this member from the board?')) return;
    await supabase.from('board_members').delete().eq('board_id', boardId).eq('user_id', userId);
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-sm bg-white h-full shadow-2xl overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between z-10">
          <h2 className="font-semibold text-slate-900">Members</h2>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Invite */}
          {isAdmin && (
            <div>
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                Invite Member
              </h3>
              <form onSubmit={invite} className="space-y-3">
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="user@email.com"
                    className="w-full border border-slate-300 rounded-lg pl-10 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500/50 transition-all"
                  />
                </div>
                <div className="flex gap-2">
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as 'member' | 'guest')}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 transition-all flex-1"
                  >
                    <option value="member">Member</option>
                    <option value="guest">Guest</option>
                  </select>
                  <button
                    type="submit"
                    disabled={inviting || !email.trim()}
                    className="bg-slate-900 text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 flex items-center gap-2"
                  >
                    {inviting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                    Invite
                  </button>
                </div>
                {error && (
                  <p className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">{error}</p>
                )}
                {success && (
                  <p className="text-xs text-emerald-600 bg-emerald-50 rounded-lg px-3 py-2">
                    {success}
                  </p>
                )}
              </form>
            </div>
          )}

          {/* Member list */}
          <div>
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
              Board Members ({members.length})
            </h3>
            <div className="space-y-2">
              {members.map((m) => {
                const isOwner = m.id === ownerId;
                const isMe = m.id === user?.id;
                const Icon = isOwner ? Crown : ROLE_ICONS[m.role] ?? UserIcon;
                return (
                  <div
                    key={m.id}
                    className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-slate-50 transition-colors group"
                  >
                    <Avatar profile={m} size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium text-slate-800 truncate">
                          {m.display_name}
                        </span>
                        {isMe && (
                          <span className="text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                            You
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 truncate">{m.email}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="flex items-center gap-1 text-xs text-slate-500 bg-slate-100 px-2 py-1 rounded-md">
                        <Icon className="w-3 h-3" />
                        <span className="capitalize">{isOwner ? 'Owner' : m.role}</span>
                      </div>
                      {isAdmin && !isOwner && (
                        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
                          <select
                            value={m.role}
                            onChange={(e) =>
                              changeRole(m.id, e.target.value as 'admin' | 'member' | 'guest')
                            }
                            className="text-xs border border-slate-200 rounded px-1.5 py-1 focus:outline-none bg-white"
                          >
                            <option value="admin">Admin</option>
                            <option value="member">Member</option>
                            <option value="guest">Guest</option>
                          </select>
                          <button
                            onClick={() => removeMember(m.id)}
                            className="p-1 text-slate-400 hover:text-rose-500 rounded transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Role legend */}
          <div className="bg-slate-50 rounded-lg p-4 space-y-2">
            <h4 className="text-xs font-semibold text-slate-600 mb-1">Role Permissions</h4>
            <div className="space-y-1.5 text-xs text-slate-500">
              <div className="flex items-center gap-2">
                <Crown className="w-3.5 h-3.5 text-amber-500" />
                <span><b className="text-slate-700">Owner</b> — full control, can delete board</span>
              </div>
              <div className="flex items-center gap-2">
                <Shield className="w-3.5 h-3.5 text-sky-500" />
                <span><b className="text-slate-700">Admin</b> — manage columns, members, cards</span>
              </div>
              <div className="flex items-center gap-2">
                <UserIcon className="w-3.5 h-3.5 text-emerald-500" />
                <span><b className="text-slate-700">Member</b> — create and edit cards</span>
              </div>
              <div className="flex items-center gap-2">
                <Eye className="w-3.5 h-3.5 text-slate-400" />
                <span><b className="text-slate-700">Guest</b> — view and comment on cards</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
