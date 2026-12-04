import { Link, useLocation } from 'react-router-dom';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  linked?: boolean;
}

const sizeMap = {
  sm: { text: 'text-xl', icon: 'w-6 h-6' },
  md: { text: 'text-2xl', icon: 'w-8 h-8' },
  lg: { text: 'text-4xl', icon: 'w-10 h-10' },
  xl: { text: 'text-6xl', icon: 'w-14 h-14' },
};

export default function Logo({ size = 'md', linked = false }: LogoProps) {
  const location = useLocation();
  const isProtectedPage = !['/', '/signup', '/signin', '/reset-password'].includes(location.pathname);
  const s = sizeMap[size];
  const content = (
    <div className="flex items-center gap-2 select-none">
      <div className={`${s.icon} relative flex items-center justify-center`}>
        <svg viewBox="0 0 48 48" className="w-full h-full">
          <defs>
            <linearGradient id="goldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#f0cc4c" />
              <stop offset="50%" stopColor="#edb820" />
              <stop offset="100%" stopColor="#d4a017" />
            </linearGradient>
          </defs>
          <path
            d="M24 6 C20 6 17 9 17 13 L17 20 L15 20 C13.5 20 12 21.5 12 23 L12 38 C12 39.5 13.5 41 15 41 L33 41 C34.5 41 36 39.5 36 38 L36 23 C36 21.5 34.5 20 33 20 L31 20 L31 13 C31 9 28 6 24 6 Z M24 10 C26 10 27 11.5 27 13 L27 20 L21 20 L21 13 C21 11.5 22 10 24 10 Z"
            fill="url(#goldGrad)"
          />
          <rect x="14" y="22" width="20" height="17" rx="2" fill="#08080b" opacity="0.15" />
          <circle cx="24" cy="29" r="2.5" fill="#08080b" />
          <rect x="22.5" y="30" width="3" height="6" rx="1.5" fill="#08080b" />
        </svg>
      </div>
      <span className={`font-display font-black tracking-tight text-white ${s.text}`}>
        LOCK<span className="text-gradient-gold">MART</span>
      </span>
    </div>
  );

  if (linked) {
    return <Link to={isProtectedPage ? '/dashboard' : '/'}>{content}</Link>;
  }
  return content;
}
