'use client';
import Image from "next/image";
import Link from "next/link";
import logo from "@/public/images/ndLogo.png";
import * as React from 'react';
import { Menu } from 'lucide-react';
import { createClient } from '@/utils/client';
import { useMobileSidebar } from '@/components/providers/MobileSidebarProvider';
import { openBillingPortal } from '@/lib/billing/openBillingPortal';
import { usePathname } from 'next/navigation';
import { ThemeToggle } from '@/components/theme/ThemeToggle';

// Routes that render AppSidebar, whose Theme group is the selector there.
// Every other page (public, auth, legal, API) gets one in the top bar.
const SIDEBAR_ROUTES = ['/agents', '/protected/preAuth'];
// Pages that render their own header (components/landing).
const OWN_HEADER_ROUTES = ['/', '/auth/sign-up'];

const TopBar: React.FC = () => {
  const { toggleIsOpen } = useMobileSidebar();
  const pathname = usePathname();
  const showThemeToggle = !SIDEBAR_ROUTES.includes(pathname ?? '');
  const [displayName, setDisplayName] = React.useState('');
  const [displayEmail, setDisplayEmail] = React.useState('');
  const [initials, setInitials] = React.useState('');
  const [isLoggedIn, setIsLoggedIn] = React.useState(false);

  React.useEffect(() => {
    const supabase = createClient();

    const loadUser = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) return;
      setIsLoggedIn(true);

      // Get user email (never show user ID)
      const userEmail = session.user.email || '';
      setDisplayEmail(userEmail);

      // Try to get full name from profiles table
      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name, email')
        .eq('id', session.user.id)
        .single();

      // Use full name if available, otherwise use email, fallback to 'User'
      // Never display the user ID
      const name = profile?.full_name || userEmail || 'User';
      setDisplayName(name);

      // Generate initials from name
      const initials = name
        .split(' ')
        .map((n: string) => n[0])
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase() || 'U';
      setInitials(initials);
    };

    loadUser();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        setIsLoggedIn(true);
        loadUser();
      } else {
        setIsLoggedIn(false);
        setDisplayName('');
        setDisplayEmail('');
        setInitials('');
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  // The landing page (/) renders its own sticky header (components/landing).
  if (OWN_HEADER_ROUTES.includes(pathname ?? '')) return null;

  return (
    <div className="h-16 bg-transparent border-b border-border flex items-center px-4 md:px-6 z-50 flex-shrink-0">
      {/* Left — hamburger on mobile, spacer on desktop */}
      <div className="flex-1 flex items-center">
        {isLoggedIn && (
          <button
            onClick={toggleIsOpen}
            className="md:hidden text-muted-foreground hover:text-foreground p-1"
            aria-label="Toggle menu"
          >
            <Menu className="size-6" />
          </button>
        )}
      </div>

      {/* Center — logo + wordmark; links to the home dashboard when signed in,
          otherwise to the public welcome page. */}
      <Link
        href={isLoggedIn ? "/agents" : "/"}
        aria-label={isLoggedIn ? "Go to home" : "Go to welcome page"}
        className="flex items-center justify-center gap-2"
      >
        <Image src={logo} alt="NoteDoctorAiLogo" className="brand-logo h-8 w-auto" />
        {/* The wordmark yields to the logo on phones; the mark alone still
          identifies the app. */}
        <span className="hidden sm:inline text-md font-bold text-foreground">NoteDoctorAi</span>
      </Link>

      {/* Right — user info */}
      <div className="flex-1 flex items-center justify-end gap-3">
        {showThemeToggle && <ThemeToggle />}
        {isLoggedIn && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={openBillingPortal}
              aria-label="Billing"
              title="Billing"
              className="w-9 h-9 bg-blue-600 rounded-full flex items-center justify-center flex-shrink-0 transition-shadow hover:ring-2 hover:ring-ring/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <span className="text-sm font-semibold text-white">{initials || 'U'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default TopBar;