import React, { useEffect, useRef, useState } from 'react';
import SideMenu from '../components/sidemenu';
import Header from '../components/header';
import { useSidebar } from '../context/SidebarContext';
import { ToastProvider } from '../components/crm/ui';
import { MyDataCenter } from '../components/crm/EmployeeFinder';

export default function MyDataCenterPage() {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { isOpen, isMobile, isHydrated } = useSidebar();
  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(72);
  useEffect(() => {
    const update = () => headerRef.current && setHeaderHeight(headerRef.current.offsetHeight);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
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
          <div className="max-w-7xl mx-auto">
            <div className="mb-4">
              <h1 className="text-xl font-semibold text-gray-900">Data Center</h1>
              <p className="text-sm text-gray-500">Businesses you found with Find businesses. Assign them to yourself to work on them as a task.</p>
            </div>
            <ToastProvider><MyDataCenter /></ToastProvider>
          </div>
        </main>
      </div>
    </div>
  );
}
