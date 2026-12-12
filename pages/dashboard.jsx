import SideMenu from "../components/sidemenu";
import Header from "../components/header";
import { useState, useEffect, useRef } from "react";
import { SidebarProvider } from "../context/SidebarContext";
import { useSidebar } from "../context/SidebarContext";
import { useRouter } from "next/router";
import { useUserInfo } from "../context/UserInfoContext";
import { useAuth } from "../context/AuthContext";
import Loader from "../loader/Loader";
import EmployeeHome from "../components/dashboard/EmployeeHome";
import useNotesTasks from "../hooks/useNotesTasks";
import useAnnouncements from "../hooks/useAnnouncements";
import { decryptToken } from "../utils/session";




function DashboardContent() {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { isOpen, isMobile, isHydrated } = useSidebar();
  const router = useRouter();
  const { token } = router.query;
  const { ci, aid } = decryptToken(token);
  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(72);
  const { user, loading, error } = useUserInfo();
  const { user: sessionUser } = useAuth();
  const [notification, setNotification] = useState({ show: false, message: "" });
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  
  const tasksHook = useNotesTasks(ci, aid);
  const announcementsHook = useAnnouncements(ci, aid);

  
  // Only the profile blocks the page; the cards fill in as their data
  // arrives. (Employees without HR rights cannot list staff, which is
  // expected, so that error is not shown.)
  const isAnyLoading = loading && !user;
  const anyError = !user && error ? error : null;

  
  useEffect(() => {
    if (router.isReady && (!ci || !aid)) {
      router.replace("/auth/login");
    }
  }, [router.isReady, ci, aid]);

  useEffect(() => {
    if (error) {
      setNotification({ show: true, message: `Error loading user info: ${error}` });
      const timer = setTimeout(() => setNotification({ show: false, message: "" }), 2000);
      return () => clearTimeout(timer);
    }
  }, [error]);

  // Responsive marginLeft for content (matches header)
  const getContentMarginLeft = () => {
    if (!isHydrated) {
      return 232; // Default to expanded sidebar during SSR
    }
    if (isMobile) {
      return 0;
    }
    return isOpen ? 232 : 64;
  };

  // Dynamically set main content top padding to header height
  useEffect(() => {
    function updateHeaderHeight() {
      if (headerRef.current) {
        setHeaderHeight(headerRef.current.offsetHeight);
      }
    }
    updateHeaderHeight();
    window.addEventListener("resize", updateHeaderHeight);
    return () => window.removeEventListener("resize", updateHeaderHeight);
  }, []);

  // Hamburger handler for mobile
  const handleMobileSidebarToggle = () => setMobileSidebarOpen((v) => !v);
  const handleMobileSidebarClose = () => setMobileSidebarOpen(false);

  // Ensure mobile sidebar is closed by default when switching to mobile view
  useEffect(() => {
    function handleResize() {
      if (window.innerWidth < 640) {
        setMobileSidebarOpen(false);
      }
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Only return after all hooks
  if (!ci || !aid) return null;
  if (isAnyLoading) {
    return <div className="flex items-center justify-center min-h-screen w-full"><Loader /></div>;
  }
  if (anyError) {
    return <div className="flex items-center justify-center min-h-screen w-full"><Loader />Error: {anyError}</div>;
  }

  return (
    <>
      {notification.show && (
        <div className="fixed top-8 left-1/2 transform -translate-x-1/2 z-50 transition-all duration-300">
          <div className="bg-red-600 px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium text-white flex items-center gap-2 animate-slideDown">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-white"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            {notification.message}
          </div>
        </div>
      )}
      {anyError && (
        <div className="fixed top-20 left-1/2 transform -translate-x-1/2 z-50 transition-all duration-300">
          <div className="bg-red-600 px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium text-white flex items-center gap-2 animate-slideDown">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-white"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            {anyError}
          </div>
        </div>
      )}
      {/* Profile Preview Modal */}
      {profileModalOpen && user && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-8 relative border-2 border-green-300 animate-fadeIn">
            <button
              className="absolute top-4 right-4 text-gray-400 hover:text-green-500 text-2xl transition-colors rounded-full p-1 focus:outline-none focus:ring-2 focus:ring-green-300 bg-white/70 shadow-md hover:bg-green-100"
              onClick={() => setProfileModalOpen(false)}
              aria-label="Close"
              style={{ lineHeight: 1 }}
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" stroke="currentColor" strokeWidth="2" fill="none" /><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
            <div className="flex flex-col items-center mb-6">
              <div className="w-20 h-20 rounded-full bg-gradient-to-br from-green-200 via-pink-200 to-green-200 flex items-center justify-center shadow-lg mb-2 overflow-hidden">
                {user.photo ? (
                  <img 
                    src={user.photo.startsWith('data:') ? user.photo : `data:image/jpeg;base64,${user.photo}`}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.target.style.display = 'none';
                      e.target.nextSibling.style.display = 'flex';
                    }}
                  />
                ) : null}
                <svg className={`w-12 h-12 text-green-500 ${user.photo ? 'hidden' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.121 17.804A13.937 13.937 0 0112 15c2.5 0 4.847.655 6.879 1.804M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
              </div>
              <h2 className="text-base font-semibold text-gray-900 mb-1">Your Profile</h2>
              <span className="text-[var(--brand-strong)] text-base font-medium">Employee Details</span>
            </div>
            <div className="space-y-3">
              <div><span className="text-xs text-gray-500">Name</span><br/><span className="text-sm font-medium text-gray-900">{`${user?.firstName || ''} ${user?.lastName || ''}`|| '-'}</span></div>
              <div><span className="text-xs text-gray-500">Email</span><br/><span className="text-sm text-gray-900">{user.email || '-'}</span></div>
              <div><span className="text-xs text-gray-500">Department</span><br/><span className="text-sm text-gray-900">{user.department || '-'}</span></div>
              <div><span className="text-xs text-gray-500">Designation</span><br/><span className="text-sm text-gray-900">{user.role || '-'}</span></div>              <div><span className="text-xs text-gray-500">Phone</span><br/><span className="text-sm text-gray-900">{user.phone || '-'}</span></div>
              {user.address && (<div><span className="text-xs text-gray-500">Address</span><br/><span className="text-sm text-gray-900">{user.address}</span></div>)}
              {user.joinedAt && (<div><span className="text-xs text-gray-500">Joined At</span><br/><span className="text-sm text-gray-900">{new Date(user.joinedAt.seconds ? user.joinedAt.seconds * 1000 : user.joinedAt).toLocaleDateString()}</span></div>)}
            </div>
          </div>
        </div>
      )}
      <div className="bg-[#f7f8fa] min-h-screen flex relative">
        {/* Sidebar for desktop */}
        <div
          className="hidden sm:block fixed top-0 left-0 h-full z-40"
          style={{ width: 232 }}
        >
          <SideMenu />
        </div>
        {/* Sidebar for mobile (full screen overlay) */}
        {mobileSidebarOpen && (
          <div className="sm:hidden fixed inset-0 z-50 bg-white">
            <button
              className="absolute top-4 right-4 z-60 text-3xl text-gray-500"
              aria-label="Close sidebar"
              onClick={handleMobileSidebarClose}
            >
              &times;
            </button>
            <SideMenu mobileOverlay={true} />
          </div>
        )}
        {/* Main content area */}
        <div
          className="flex-1 flex flex-col min-h-screen transition-all duration-300"
          style={{ marginLeft: getContentMarginLeft() }}
        >
          {/* Header */}
          <Header
            ref={headerRef}
            onMobileSidebarToggle={handleMobileSidebarToggle}
            mobileSidebarOpen={mobileSidebarOpen}
            username={`${user?.firstName || ''} ${user?.lastName || ''}`|| "Employee"}
            companyName={user?.company || "Department"}
          />
          <main
            className="transition-all duration-300 px-3 sm:px-8 pb-10"
            style={{ marginLeft: 0, paddingTop: headerHeight + 20 }}
          >
            <EmployeeHome
              user={{ ...user, companyId: ci, id: aid, companyName: sessionUser?.companyName || user?.company || "" }}
              tasks={tasksHook.tasks || []}
              announcements={announcementsHook.announcements || []}
              readStatus={announcementsHook.readStatus || {}}
            />
          </main>
        </div>
      </div>
    </>
  );
}

export default function Dashboard() {
  return (
    <SidebarProvider>
      <DashboardContent />
    </SidebarProvider>
  );
}
