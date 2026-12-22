// Social media for employees the admin allowed (admin: Lead Management →
// Settings → Employee permissions). Create, Posts and Insights only; Ads and
// connecting accounts stay in the admin panel.
import React, { useEffect, useRef, useState } from 'react';
import SideMenu from '../components/sidemenu';
import Header from '../components/header';
import { useSidebar } from '../context/SidebarContext';
import { ToastProvider, ErrorBanner, LoadingBlock, EmptyState } from '../components/crm/ui';
import { PageHeader, Segmented } from '../components/ui/saas';
import { Composer, PostsList, useSocialData } from '../components/crm/SocialPanel';
import SocialInsights from '../components/crm/SocialInsights';
import { crmFetch } from '../utils/crmClient';

const TABS = ['create', 'posts', 'insights'];

function SocialWorkspace() {
  const { accountsData, postsList, error, load, addPost } = useSocialData();
  const [tab, setTab] = useState(() => {
    if (typeof window === 'undefined') return 'create';
    const t = new URLSearchParams(window.location.search).get('tab');
    return TABS.includes(t) ? t : 'create';
  });
  if (error) return <ErrorBanner error={error} onRetry={load} />;
  if (!accountsData) return <LoadingBlock label="Loading social accounts…" />;
  const accounts = accountsData.accounts;
  const processing = (postsList || []).filter((p) => p.status === 'processing').length;
  return (
    <>
      <div className="mb-4 overflow-x-auto">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'create', label: 'Create' },
            { value: 'posts', label: 'Posts', count: processing || undefined },
            { value: 'insights', label: 'Insights' },
          ]}
        />
      </div>
      {tab === 'create' && (accounts.length
        ? <Composer accounts={accounts} onPosted={addPost} />
        : <div className="rounded-xl bg-white shadow-sm"><EmptyState title="No Facebook Page connected" description="Ask your admin to connect the company's Facebook Page (Social Media → Accounts in the admin panel)." /></div>)}
      {tab === 'posts' && <PostsList posts={postsList} hasAccounts={accounts.length > 0} />}
      {tab === 'insights' && <SocialInsights accounts={accounts} />}
    </>
  );
}

export default function SocialPage() {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { isOpen, isMobile, isHydrated } = useSidebar();
  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(72);
  const [allowed, setAllowed] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const update = () => headerRef.current && setHeaderHeight(headerRef.current.offsetHeight);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  useEffect(() => { crmFetch('/api/crm/social/access').then((r) => setAllowed(r.allowed), setError); }, []);
  const marginLeft = !isHydrated ? 270 : isMobile ? 0 : isOpen ? 232 : 64;

  return (
    <div className="bg-[#f7f8fa] min-h-screen flex relative">
      <div className="hidden sm:block fixed top-0 left-0 h-full z-40" style={{ width: 232 }}><SideMenu /></div>
      {mobileSidebarOpen && (
        <div className="sm:hidden fixed inset-0 z-50 bg-white">
          <button className="absolute top-4 right-4 z-60 text-3xl text-gray-500" aria-label="Close sidebar" onClick={() => setMobileSidebarOpen(false)}>&times;</button>
          <SideMenu mobileOverlay />
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen transition-all duration-300" style={{ marginLeft }}>
        <Header ref={headerRef} onMobileSidebarToggle={() => setMobileSidebarOpen((v) => !v)} mobileSidebarOpen={mobileSidebarOpen} />
        <main className="px-3 sm:px-6 pb-12" style={{ paddingTop: headerHeight + 20 }}>
          <div className="max-w-6xl mx-auto">
            <PageHeader title="Social media" subtitle="Posts, Reels and Stories for the company's Facebook Pages and Instagram accounts" />
            <ToastProvider>
              {error && <ErrorBanner error={error} />}
              {!error && allowed === null && <LoadingBlock />}
              {allowed === false && (
                <div className="rounded-xl bg-white shadow-sm" data-testid="social-no-access">
                  <EmptyState title="No social media access" description="Your admin has not given you access to social media posting." />
                </div>
              )}
              {allowed && <SocialWorkspace />}
            </ToastProvider>
          </div>
        </main>
      </div>
    </div>
  );
}
