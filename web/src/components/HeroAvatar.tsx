import { useEffect, useState } from 'react';
import type { Hero } from '../types';

interface Props {
  hero: Pick<Hero, 'id' | 'name' | 'avatar_path'>;
  className?: string;
  size?: number;
}

function initials(name: string): string {
  const words = name.replace(/\([^)]*\)/g, '').trim().split(/\s+/).filter(Boolean);
  const meaningful = words.filter((word) => !['Magister', 'Captain', 'Commander', 'Director'].includes(word));
  const source = meaningful.length ? meaningful : words;
  return source.slice(0, 2).map((word) => word[0]?.toUpperCase() ?? '').join('') || 'OS';
}

export default function HeroAvatar({ hero, className = '', size }: Props) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [hero.id, hero.avatar_path]);
  const style = size ? { width: size, height: size } : undefined;
  return (
    <span className={`hero-avatar ${className}`} style={style} aria-label={`${hero.name} avatar`}>
      {!failed ? <img src={hero.avatar_path || `/heroes/${hero.id}.png`} alt={hero.name}
        onError={() => setFailed(true)} /> : <span className="hero-avatar-fallback">{initials(hero.name)}</span>}
    </span>
  );
}
