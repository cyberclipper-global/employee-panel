// Loading states.
//
//  <Loader />          used by pages while their data loads: the side menu
//                      and header show at once and a spinner sits in the
//                      content area, so clicking a menu item opens the page
//                      immediately instead of a blank full-screen loader.
//  <Loader overlay />  full-screen "please wait" cover (e.g. while a form is
//                      being submitted).
import React, { useState } from "react";
import SideMenu from "../components/sidemenu";
import Header from "../components/header";
import { useSidebar } from "../context/SidebarContext";
import { useUserInfo } from "../context/UserInfoContext";

function Cubes({ size = 60 }) {
  const cube = Math.round(size * 0.4);
  return (
    <div className="cube-spinner" role="status" aria-label="Loading">
      <div className="cube cube1"></div>
      <div className="cube cube2"></div>
      <div className="cube cube3"></div>
      <div className="cube cube4"></div>
      <style jsx>{`
        .cube-spinner {
          width: ${size}px;
          height: ${size}px;
          display: grid;
          grid-template-columns: 1fr 1fr;
          grid-template-rows: 1fr 1fr;
          gap: ${Math.round(size / 7.5)}px;
          transform: rotate(45deg);
        }
        .cube {
          width: ${cube}px;
          height: ${cube}px;
          background: #16a34a;
          border-radius: 6px;
          animation: cube-bounce 1.2s infinite ease-in-out;
        }
        .cube1 { animation-delay: 0s; }
        .cube2 { animation-delay: 0.2s; }
        .cube3 { animation-delay: 0.4s; }
        .cube4 { animation-delay: 0.6s; }
        @keyframes cube-bounce {
          0%, 100% { transform: scale(1) translateY(0); background: #16a34a; }
          30% { transform: scale(1.2) translateY(-12px); background: #fff; box-shadow: 0 4px 16px #16a34a; }
          60% { transform: scale(1) translateY(0); background: #16a34a; }
        }
      `}</style>
    </div>
  );
}

function PageLoading() {
  const { isOpen, isMobile, isHydrated } = useSidebar();
  const info = useUserInfo();
  const [mobileOpen, setMobileOpen] = useState(false);
  const marginLeft = !isHydrated ? 270 : isMobile ? 0 : isOpen ? 270 : 64;
  return (
    <div className="page-loading fixed inset-0 z-[45] bg-[#fbf9f4] overflow-hidden">
      <div className="hidden sm:block fixed top-0 left-0 h-full z-40" style={{ width: 270 }}>
        <SideMenu />
      </div>
      {mobileOpen && (
        <div className="sm:hidden fixed inset-0 z-50 bg-white">
          <button className="absolute top-4 right-4 text-3xl text-gray-500" aria-label="Close sidebar" onClick={() => setMobileOpen(false)}>&times;</button>
          <SideMenu mobileOverlay={true} />
        </div>
      )}
      <div className="flex flex-col h-full transition-all duration-300" style={{ marginLeft }}>
        <Header onMobileSidebarToggle={() => setMobileOpen(true)} mobileSidebarOpen={mobileOpen} />
        <div className="flex-1 flex items-center justify-center" style={{ paddingTop: 72 }}>
          <Cubes size={44} />
        </div>
      </div>
    </div>
  );
}

export default function Loader({ overlay = false }) {
  if (!overlay) return <PageLoading />;
  return (
    <div className="loader-center">
      <Cubes />
      <style jsx>{`
        .loader-center {
          position: fixed;
          top: 0;
          left: 0;
          width: 100vw;
          height: 100vh;
          display: flex;
          align-items: center;
          justify-content: center;
          pointer-events: none;
          z-index: 9999;
          background: #fff;
        }
      `}</style>
    </div>
  );
}
