"use client";

import React, { useState, useRef, useEffect, forwardRef } from "react";
import { User, LogOut } from "lucide-react";
import { useSidebar } from "../context/SidebarContext";
import { useRouter } from "next/router";
import { useAuth } from "../context/AuthContext";
import { useUserInfo } from "../context/UserInfoContext";

// Refactor Header to use forwardRef
const Header = forwardRef(function Header(
  { onMobileSidebarToggle, mobileSidebarOpen },
  ref
) {
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [showLogoutPopup, setShowLogoutPopup] = useState(false);
  const [windowWidth, setWindowWidth] = useState(
    typeof window !== "undefined" ? window.innerWidth : 1024
  );
  const dropdownRef = useRef(null);
  const { isOpen } = useSidebar();
  const router = useRouter();
  const { logout, user: sessionUser } = useAuth();
  const { token } = router.query;
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < 640 : true
  );

  // Fetch logged-in employee info
  const { user } = useUserInfo();
  // The server session already knows the name and company, so the header is
  // filled at once even before (or without) the profile document loading.
  const profileName = user?.firstName ? `${user.firstName} ${user.lastName || ""}`.trim() : user?.name;
  const displayUsername = profileName || sessionUser?.name || "";
  const displayCompany = sessionUser?.companyName || user?.company || "";

  // Track window width for responsive margin
  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Compute left and width for header
  const getHeaderLeft = () => {
    if (windowWidth < 640) return 0;
    return isOpen ? 232 : 64;
  };
  const getHeaderWidth = () => {
    if (windowWidth < 640) return "100%";
    return `calc(100% - ${isOpen ? 232 : 64}px)`;
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Track window width for mobile responsiveness
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const handleProfileClick = () => {
    // Navigate to admin info edit page, preserve token if available
    setIsDropdownOpen(false);
    if (token) {
      router.push(`/employeeinfo_edit`);
    } else {
      router.push("/employeeinfo_edit");
    }
  };

  const handleLogoutClick = () => {
    setShowLogoutPopup(true);
    setIsDropdownOpen(false);
  };

  const handleConfirmLogout = async () => {
    setShowLogoutPopup(false);
    if (typeof window !== "undefined") {
      localStorage.setItem("logoutSuccess", "1");
    }
    // Ends the server session, signs out of Firebase and goes to the login page.
    await logout();
  };

  const handleCancelLogout = () => {
    setShowLogoutPopup(false);
  };

  const first = String(displayUsername || "").trim().split(/\s+/)[0] || "";
  const initial = (first[0] || "A").toUpperCase();
  // Opens on hover (desktop) and on click (touch screens).
  const closeTimer = useRef(null);
  const openMenu = () => { clearTimeout(closeTimer.current); setIsDropdownOpen(true); };
  const closeMenuSoon = () => { clearTimeout(closeTimer.current); closeTimer.current = setTimeout(() => setIsDropdownOpen(false), 150); };

  // Desktop: no bar at all, only the profile icon in the top-right corner
  // (zero height, so pages start at the top). Phones keep a slim bar for the menu button.
  return (
    <header
      ref={ref}
      className={isMobile
        ? "bg-white/95 backdrop-blur border-b border-gray-200 px-4 py-1.5 fixed top-0 z-30"
        : "fixed top-0 right-0 z-30 h-0"}
      style={isMobile ? { left: getHeaderLeft(), width: getHeaderWidth() } : undefined}
    >
      <div className={isMobile ? "flex h-10 items-center justify-between" : "absolute right-4 top-3"}>
        <div className="flex items-center">
          {isMobile && (
            <button
              type="button"
              className="inline-flex items-center justify-center rounded-md p-1.5 text-gray-700 hover:bg-gray-100 focus:outline-none"
              onClick={onMobileSidebarToggle}
              aria-label="Open sidebar"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-6 h-6">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5M3.75 17.25h16.5" />
              </svg>
            </button>
          )}
        </div>

        {/* Profile: icon only; name, company and options on hover */}
        <div className="relative" ref={dropdownRef} onMouseEnter={openMenu} onMouseLeave={closeMenuSoon}>
          <button
            type="button"
            onClick={() => setIsDropdownOpen((v) => !v)}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--brand)] text-sm font-semibold text-white ring-2 ring-white hover:ring-[var(--brand)]/30 focus:outline-none focus:ring-[var(--brand)]/40"
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={isDropdownOpen}
            title={displayUsername}
          >
            {first ? initial : <User className="w-4 h-4" />}
          </button>
          {isDropdownOpen && (
            <div className="absolute right-0 top-full z-50 pt-2" role="menu">
              <div className="w-60 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
                <div className="border-b border-gray-100 px-4 py-3">
                  <div className="truncate text-sm font-semibold text-gray-900">{displayUsername}</div>
                  <div className="truncate text-xs text-gray-500">{displayCompany}</div>
                </div>
                <button type="button" role="menuitem" onClick={handleProfileClick} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50">
                  <User className="w-4 h-4 text-gray-500" />
                  <span>Profile</span>
                </button>
                <button type="button" role="menuitem" onClick={handleLogoutClick} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm text-red-600 hover:bg-red-50">
                  <LogOut className="w-4 h-4" />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          )}
          {showLogoutPopup && (
            <div className="fixed inset-0 flex items-center justify-center z-50 bg-black/20">
              <div className="bg-white rounded-lg shadow-lg p-6 w-80 border border-gray-200 flex flex-col items-center">
                <h3 className="text-lg font-semibold mb-4 text-gray-800">Confirm Logout</h3>
                <p className="mb-6 text-gray-600">Are you sure you want to logout?</p>
                <div className="flex space-x-12">
                  <button onClick={handleConfirmLogout} className="px-4 py-2 rounded bg-red-600 text-white font-semibold hover:bg-red-700 transition-colors duration-150">Confirm</button>
                  <button onClick={handleCancelLogout} className="px-4 py-2 rounded bg-gray-100 text-gray-800 font-semibold hover:bg-gray-200 transition-colors duration-150">Cancel</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
});

export default Header;
