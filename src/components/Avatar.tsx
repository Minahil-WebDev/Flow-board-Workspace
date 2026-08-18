import type { Profile } from '@/lib/supabase';

type Props = {
  profile: Pick<Profile, 'display_name' | 'avatar_color' | 'id'> | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  ring?: boolean;
};

const sizeMap = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
};

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function Avatar({ profile, size = 'sm', ring }: Props) {
  if (!profile) {
    return (
      <div
        className={`${sizeMap[size]} rounded-full bg-slate-300 text-slate-600 flex items-center justify-center font-semibold ${
          ring ? 'ring-2 ring-white' : ''
        }`}
      >
        ?
      </div>
    );
  }
  return (
    <div
      className={`${sizeMap[size]} rounded-full flex items-center justify-center font-semibold text-white shrink-0 ${
        ring ? 'ring-2 ring-white' : ''
      }`}
      style={{ backgroundColor: profile.avatar_color }}
      title={profile.display_name}
    >
      {getInitials(profile.display_name)}
    </div>
  );
}
