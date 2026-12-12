import SideMenu from "../components/sidemenu";
import Header from "../components/header";
import { useState, useEffect, useRef } from "react";
import { SidebarProvider } from "../context/SidebarContext";

import { useSidebar } from "../context/SidebarContext";
import { useRouter } from "next/router";
import { useUserInfo } from "../context/UserInfoContext";
import Loader from "../loader/Loader";
import { Fragment } from "react";
import RegisterEmployeeForm from "../components/RegisterEmployeeForm";
import Head from "next/head";
import useStoreEmployees from "../hooks/useStoreEmployees";
import { Pen, Trash2 } from "lucide-react";
import { PageHeader, KpiStrip, Toolbar, SearchInput, selectCls, primaryBtn, tableWrap, tableCls, theadCls, thCls, tbodyCls, tdCls, rowCls, Chip, statusTone, IconBtn, Avatar, EmptyRow } from "../components/ui/saas";
import { decryptToken } from "../utils/session";
function EmployeesContent() {
  const router = useRouter();
  const { token } = router.query;
  const { ci, aid } = decryptToken(token);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { isOpen, isMobile, isHydrated } = useSidebar();
  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(72);
  const { user, loading, error } = useUserInfo();
  const [notification, setNotification] = useState({
    show: false,
    message: "",
    color: "green", // 'green' for success, 'red' for delete
  });
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showEmployeeModal, setShowEmployeeModal] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [editMode, setEditMode] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteEmpId, setDeleteEmpId] = useState(null);
  const { employees, loading: empLoading, addEmployee, updateEmployee, deleteEmployee, error: empError } = useStoreEmployees(ci);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [copiedEmployeeId, setCopiedEmployeeId] = useState(null);
  const [allowEmployeeToEdit, setAllowEmployeeToEdit] = useState(false);

  // Add handler for form submit
  const handleAddEmployee = async (form, customQA) => {
    await addEmployee({ ...form, customQA });
    setShowRegisterModal(false);
    setNotification({ show: true, message: "Employee registered successfully!", color: "green" });
    setTimeout(() => setNotification({ show: false, message: "", color: "green" }), 2000);
  };

  // Add handler for edit
  const handleEditEmployee = (emp) => {
    setSelectedEmployee(emp);
    setEditMode(true);
    setShowEmployeeModal(true);
  };
  // Add handler for view
  const handleViewEmployee = (emp) => {
    setSelectedEmployee(emp);
    setEditMode(false);
    setShowEmployeeModal(true);
    setAllowEmployeeToEdit(emp.allowEmployeeToEdit || false);
  };
  // Add handler for delete
  const handleDeleteEmployee = async (id) => {
    await deleteEmployee(id); // Hard delete
    setShowDeleteConfirm(false);
    setDeleteEmpId(null);
    setNotification({ show: true, message: "Employee deleted successfully!", color: "red" });
    setTimeout(() => setNotification({ show: false, message: "", color: "red" }), 2000);
  };

  // Add handler for copy employee ID
  const handleCopyEmployeeId = (id) => {
    if (navigator && navigator.clipboard) {
      navigator.clipboard.writeText(id);
      setCopiedEmployeeId(id);
      setNotification({ show: true, message: `Employee ID copied!`, color: "green" });
      setTimeout(() => {
        setNotification({ show: false, message: "", color: "green" });
        setCopiedEmployeeId(null);
      }, 1000);
    }
  };

  useEffect(() => {
    if (router.isReady && (!ci || !aid)) {
      router.replace("/auth/login");
    }
  }, [router.isReady, ci, aid]);

  useEffect(() => {
    if (error) {
      setNotification({
        show: true,
        message: `Error loading user info: ${error}`,
      });
      const timer = setTimeout(
        () => setNotification({ show: false, message: "" }),
        2000
      );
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

  // Filter employees by search and status
  const filteredEmployees = employees.filter(emp => {
    // Status filter
    const statusMatch = !statusFilter || (emp.status || "Active") === statusFilter;
    // Search filter (name, email, id)
    const q = searchQuery.trim().toLowerCase();
    const name = `${emp.firstName || ''} ${emp.lastName || ''}`.toLowerCase();
    const email = (emp.email || '').toLowerCase();
    const id = (emp.employeeId || emp.id || '').toLowerCase();
    const searchMatch = !q || name.includes(q) || email.includes(q) || id.includes(q);
    return statusMatch && searchMatch;
  });

  // Summary stats
  const totalEmployees = employees.length;
  const activeEmployees = employees.filter(emp => (emp.status || "Active") === "Active").length;
  const inactiveEmployees = employees.filter(emp => (emp.status || "Active") !== "Active").length;

  // Only return after all hooks
  if (!ci || !aid) return null;
  if ((loading && !user) || empLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen w-full">
        <Loader />
      </div>
    );
  }

  // Helper to format Firestore Timestamp, string, or Date
  function formatTimestamp(ts) {
    if (!ts) return 'N/A';
    if (typeof ts === 'object' && ts.seconds) {
      // Firestore Timestamp
      return new Date(ts.seconds * 1000).toLocaleString();
    }
    if (typeof ts === 'string' || typeof ts === 'number') {
      const d = new Date(ts);
      if (!isNaN(d.getTime())) return d.toLocaleString();
    }
    if (ts instanceof Date) return ts.toLocaleString();
    return 'N/A';
  }

  return (
    <>
      <Head>
        <style>{`html,body{background-color:#f7f8fa !important;}`}</style>
      </Head>
      {notification.show && (
        <div className={`fixed top-8 left-1/2 transform -translate-x-1/2 z-50 transition-all duration-300 ${notification.color === 'green' ? 'bg-green-500' : 'bg-gradient-to-r from-red-500 to-pink-500'} text-white px-7 py-3 rounded-xl shadow-xl font-semibold flex items-center gap-2 text-lg animate-slideDown`}>
          {notification.color === 'green' ? (
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-white">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          ) : (
            // Red tick for delete success
            notification.message === 'Employee deleted successfully!' ? (
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-red-200">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-white">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            )
          )}
          {notification.message}
        </div>
      )}
      {/* Register Employee Modal */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/10 backdrop-blur">
          <div className="relative w-full max-w-3xl mx-auto bg-white rounded-xl shadow-2xl p-6 overflow-y-auto max-h-[90vh]">
            <button
              className="absolute top-2 left-4 px-4 py-2 bg-gray-200 hover:bg-gray-300 rounded text-gray-700 font-semibold"
              onClick={() => setShowRegisterModal(false)}
            >
              &#8592; Back
            </button>
            <RegisterEmployeeForm onSubmit={handleAddEmployee} onCancel={() => setShowRegisterModal(false)} />
          </div>
        </div>
      )}
      {/* Employee Detail Modal (View/Edit) */}
      {showEmployeeModal && selectedEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/10 backdrop-blur">
          <div className="relative w-full max-w-2xl md:max-w-4xl mx-auto bg-gradient-to-br from-green-50 via-white to-green-50 rounded-xl shadow-2xl p-10 overflow-y-auto max-h-[90vh] border border-green-200 ring-1 ring-green-100 text-[1.15rem] md:text-xl">
            {/* Colored top border accent */}
            <div className="absolute top-0 left-0 w-full h-2 rounded-t-2xl bg-gradient-to-r from-green-500 via-pink-400 to-green-400" />
            {/* Allow Employee To Edit Toggle */}
            <div className="absolute top-4 right-4 flex items-center gap-2 z-20">
              <span className="text-sm font-semibold text-gray-500">Allow Employee to Edit</span>
              <button
                onClick={async () => {
                  const newValue = !allowEmployeeToEdit;
                  setAllowEmployeeToEdit(newValue);
                  // Update in selectedEmployee state
                  setSelectedEmployee({ ...selectedEmployee, allowEmployeeToEdit: newValue });
                  // Persist to backend
                  await updateEmployee(selectedEmployee.id, { ...selectedEmployee, allowEmployeeToEdit: newValue });
                  setNotification({ show: true, message: `Allow Employee to Edit: ${newValue ? 'Enabled' : 'Disabled'}`, color: 'green' });
                  setTimeout(() => setNotification({ show: false, message: '', color: 'green' }), 1000);
                }}
                className={`w-10 h-6 rounded-full ${allowEmployeeToEdit ? 'bg-green-500' : 'bg-gray-300'} flex items-center transition-colors duration-300`}
                type="button"
              >
                <span className={`w-5 h-5 rounded-full bg-white shadow-md transform transition-transform duration-300 ${allowEmployeeToEdit ? 'translate-x-4' : ''}`}></span>
              </button>
            </div>
            {/* Back Button */}
            <button
              className="absolute top-4 left-4 flex items-center gap-2 px-4 py-2 hover:bg-green-300 rounded text-green-700 font-semibold text-lg md:text-xl z-20"
              onClick={() => { setShowEmployeeModal(false); setEditMode(false); }}
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
            </button>
            {/* Profile Picture at the top (moved inside the border) */}
            <div className="flex flex-col items-center mb-10 mt-6 relative z-10">
              {selectedEmployee.photo ? (
                <img src={selectedEmployee.photo} alt="Profile" className="w-32 h-32 rounded-full object-cover border-4 border-green-200 shadow-lg mb-2" />
              ) : (
                <div className="w-32 h-32 rounded-full bg-gray-200 flex items-center justify-center text-gray-400 border-4 border-green-200 shadow-lg mb-2">
                  <svg className="w-16 h-16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5.121 17.804A13.937 13.937 0 0112 15c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                </div>
              )}
              {/* Registration date below profile picture */}
              <div className="text-sm text-gray-500 text-center mt-2 bg-white/80 px-4 py-1 rounded-full shadow-sm border border-gray-200">
                Registered on: <span className="font-semibold text-gray-700">{formatTimestamp(selectedEmployee.dateRegistered)}</span>
              </div>
            </div>
            {/* Employee Details Section */}
            <div className="mb-10 bg-white/90 rounded-xl p-7 border border-green-100 shadow flex flex-col gap-6">
              <div className="flex items-center gap-2 mb-4">
                <svg className="w-7 h-7 text-green-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 11c1.657 0 3-1.343 3-3s-1.343-3-3-3-3 1.343-3 3 1.343 3 3 3zm0 2c-2.67 0-8 1.337-8 4v2h16v-2c0-2.663-5.33-4-8-4z" /></svg>
                <h2 className="text-base font-semibold text-gray-900 tracking-tight">Employee Details</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-6">
                <div><span className="text-xs text-gray-500">Employee ID</span><br/>
                  <span className="text-xl md:text-2xl text-gray-800 flex items-center gap-2 font-bold">
                    {selectedEmployee.employeeId || selectedEmployee.id || '-'}
                    {(selectedEmployee.employeeId || selectedEmployee.id) && (
                      <button
                        type="button"
                        className="ml-1 px-2 py-1 bg-gray-200 hover:bg-green-200 rounded text-xs text-gray-700 flex items-center gap-1"
                        title="Copy Employee ID"
                        onClick={() => {
                          handleCopyEmployeeId(selectedEmployee.employeeId || selectedEmployee.id);
                        }}
                      >
                        {copiedEmployeeId === (selectedEmployee.employeeId || selectedEmployee.id) ? (
                          // Tick icon
                          <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                        ) : (
                          // Copy icon
                          <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <rect x="9" y="9" width="13" height="13" rx="2" stroke="currentColor" strokeWidth="2" fill="none"/>
                            <rect x="3" y="3" width="13" height="13" rx="2" stroke="currentColor" strokeWidth="2" fill="none"/>
                          </svg>
                        )}
                      </button>
                    )}
                  </span>
                </div>
                <div><span className="text-xs text-gray-500">Name</span><br/><span className="text-xl md:text-2xl text-gray-800 font-semibold">{selectedEmployee.firstName} {selectedEmployee.lastName}</span></div>
                <div><span className="text-xs text-gray-500">Email</span><br/><span className="text-sm text-gray-900">{selectedEmployee.email}</span></div>
                <div><span className="text-xs text-gray-500">Phone</span><br/><span className="text-sm text-gray-900">{selectedEmployee.phone}</span></div>
                <div><span className="text-xs text-gray-500">DOB</span><br/><span className="text-sm text-gray-900">{selectedEmployee.dob}</span></div>
                <div><span className="text-xs text-gray-500">Gender</span><br/><span className="text-sm text-gray-900">{selectedEmployee.gender}</span></div>
                <div><span className="text-xs text-gray-500">Department</span><br/><span className="text-sm text-gray-900">{selectedEmployee.department}</span></div>
                <div><span className="text-xs text-gray-500">Role</span><br/><span className="text-sm text-gray-900">{selectedEmployee.role}</span></div>
                <div><span className="text-xs text-gray-500">Status</span><br/><span className="text-sm text-gray-900">{selectedEmployee.status || 'Active'}</span></div>
                <div><span className="text-xs text-gray-500">Date Joined</span><br/><span className="text-sm text-gray-900">{selectedEmployee.dateJoined}</span></div>
                <div><span className="text-xs text-gray-500">Address</span><br/><span className="text-sm text-gray-900">{selectedEmployee.address}</span></div>
                <div><span className="text-xs text-gray-500">City</span><br/><span className="text-sm text-gray-900">{selectedEmployee.city}</span></div>
                <div><span className="text-xs text-gray-500">State</span><br/><span className="text-sm text-gray-900">{selectedEmployee.state}</span></div>
                <div><span className="text-xs text-gray-500">Country</span><br/><span className="text-sm text-gray-900">{selectedEmployee.country}</span></div>
                <div><span className="text-xs text-gray-500">ZIP Code</span><br/><span className="text-sm text-gray-900">{selectedEmployee.zip}</span></div>
                <div><span className="text-xs text-gray-500">Company</span><br/><span className="text-sm text-gray-900">{selectedEmployee.company}</span></div>
              </div>
            </div>
            <div className="my-8 border-t border-green-100" />
            {/* Custom Q&A Section */}
            <div className="mb-10">
              <div className="flex items-center gap-2 mb-3">
                <svg className="w-6 h-6 text-green-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 8.25v-1.5A2.25 2.25 0 0014.25 4.5h-4.5A2.25 2.25 0 007.5 6.75v1.5m9 0v8.25A2.25 2.25 0 0114.25 18H9.75A2.25 2.25 0 007.5 16.5V8.25m9 0H7.5" /></svg>
                <h3 className="text-base font-semibold text-gray-900 tracking-tight">Custom Q&A</h3>
              </div>
              {(selectedEmployee.customQA || []).length === 0 && <div className="text-base text-gray-400">No custom questions.</div>}
              <div className="space-y-4">
                {(selectedEmployee.customQA || []).map((qa, idx) => (
                  <div key={idx} className="bg-white rounded-xl px-6 py-4 flex flex-col md:flex-row md:items-center gap-3 border border-gray-200/80">
                    <div className="flex-1">
                      <span className="font-bold text-black text-lg md:text-xl">Q:</span> <span className="font-semibold text-black text-lg md:text-xl">{qa.question}</span>
                    </div>
                    <div className="flex-1 border-t md:border-t-0 md:border-l border-green-100 md:pl-6 pt-3 md:pt-0 mt-3 md:mt-0">
                      <span className="font-bold text-black text-lg md:text-xl">A:</span> <span className="font-semibold text-black text-lg md:text-xl">{qa.answer}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="my-8 border-t border-green-100" />
            {/* Documents Section */}
            <div className="mb-8">
              <div className="flex items-center gap-2 mb-3">
                <svg className="w-6 h-6 text-green-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 17v-2a2 2 0 012-2h2a2 2 0 012 2v2m-6 4h6a2 2 0 002-2V7a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
                <h3 className="text-base font-semibold text-gray-900 tracking-tight">Documents</h3>
              </div>
              {(selectedEmployee.documents || []).length === 0 && <div className="text-base text-gray-400">No documents uploaded.</div>}
              <ul className="list-disc pl-6">
                {(selectedEmployee.documents || []).map((doc, idx) => (
                  <li key={idx} className="mb-2">
                    <a href={doc.data} download={doc.name} target="_blank" rel="noopener noreferrer" className="text-green-600 underline text-lg md:text-xl">{doc.name}</a>
                  </li>
                ))}
              </ul>
            </div>
            {/* Status Pills, Edit Form, etc. remain unchanged */}
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-gray-900">Employee Details</h2>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-gray-500">Edit</span>
                <button onClick={() => setEditMode((v) => !v)} className={`w-10 h-6 rounded-full ${editMode ? 'bg-green-500' : 'bg-gray-300'} flex items-center transition-colors duration-300`}>
                  <span className={`w-5 h-5 rounded-full bg-white shadow-md transform transition-transform duration-300 ${editMode ? 'translate-x-4' : ''}`}></span>
                </button>
              </div>
            </div>
            <form
              className="flex flex-col gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const { id, sNo, ...updateData } = selectedEmployee;
                await updateEmployee(selectedEmployee.id, updateData);
                setShowEmployeeModal(false);
                setEditMode(false);
                setNotification({ show: true, message: "Employee updated successfully!", color: "green" });
                setTimeout(() => setNotification({ show: false, message: "", color: "green" }), 2000);
              }}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">First Name</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.firstName || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, firstName: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Last Name</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.lastName || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, lastName: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Email</label>
                  <input type="email" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.email || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, email: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Phone</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.phone || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, phone: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Department</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.department || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, department: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Role</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.role || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, role: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Date Joined</label>
                  <input type="date" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.dateJoined || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, dateJoined: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Address</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.address || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, address: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">City</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.city || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, city: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">State</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.state || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, state: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Country</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.country || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, country: e.target.value })} required disabled={!editMode} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">ZIP Code</label>
                  <input type="text" className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black" value={selectedEmployee.zip || ''} onChange={e => setSelectedEmployee({ ...selectedEmployee, zip: e.target.value })} required disabled={!editMode} />
                </div>
              </div>
              {/* Documents Section */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Documents</label>
                {(selectedEmployee.documents || []).length === 0 && <div className="text-xs text-gray-400">No documents uploaded.</div>}
                <ul className="list-disc pl-5">
                  {(selectedEmployee.documents || []).map((doc, idx) => (
                    <li key={idx} className="mb-1">
                      <a href={doc.data} download={doc.name} target="_blank" rel="noopener noreferrer" className="text-green-600 underline text-sm">{doc.name}</a>
                    </li>
                  ))}
                </ul>
              </div>
              {/* Status Pills - only in edit mode, small size, before custom questions */}
              {editMode ? (
                <div className="mt-2 mb-2">
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Status</label>
                  <div className="flex gap-2 mt-1">
                    {["Active", "Inactive", "Pending", "Terminated", "Employment Cancelled"].map(option => (
                      <button
                        key={option}
                        type="button"
                        className={`px-2 py-1 rounded-full text-xs font-semibold focus:outline-none transition-colors duration-200 ${selectedEmployee.status === option ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-700'} cursor-pointer`}
                        style={{ minWidth: 0, height: '28px', fontSize: '0.85rem' }}
                        onClick={() => setSelectedEmployee({ ...selectedEmployee, status: option })}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="mt-2 mb-2">
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Status</label>
                  <span className={`inline-block px-2 py-1 rounded-full text-xs font-semibold ${selectedEmployee.status === 'Active' ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-700'}`}>{selectedEmployee.status || 'Active'}</span>
                </div>
              )}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Custom Q&A</label>
                {(selectedEmployee.customQA || []).map((qa, idx) => (
                  <div key={idx} className="flex flex-col md:flex-row gap-2 mb-2">
                    <input type="text" placeholder="Question" value={qa.question} onChange={e => { if (!editMode) return; const updatedQA = [...selectedEmployee.customQA]; updatedQA[idx].question = e.target.value; setSelectedEmployee({ ...selectedEmployee, customQA: updatedQA }); }} className="flex-1 border rounded px-3 py-2 placeholder-gray-500 text-gray-800" disabled={!editMode} />
                    <input type="text" placeholder="Answer" value={qa.answer} onChange={e => { if (!editMode) return; const updatedQA = [...selectedEmployee.customQA]; updatedQA[idx].answer = e.target.value; setSelectedEmployee({ ...selectedEmployee, customQA: updatedQA }); }} className="flex-1 border rounded px-3 py-2 placeholder-gray-500 text-gray-800" disabled={!editMode} />
                  </div>
                ))}
                {editMode && (
                  <button type="button" onClick={() => setSelectedEmployee({ ...selectedEmployee, customQA: [...(selectedEmployee.customQA || []), { question: '', answer: '' }] })} className="mt-2 px-4 py-2 bg-green-100 text-green-700 rounded hover:bg-green-200">+ Add Custom Q&A</button>
                )}
              </div>
              {editMode && (
                <div className="flex gap-2 mt-6 justify-end">
                  <button type="button" className="bg-gray-200 hover:bg-gray-300 text-gray-800 font-semibold rounded-lg px-4 py-2 transition-colors duration-200" onClick={() => { setShowEmployeeModal(false); setEditMode(false); }}>Cancel</button>
                  <button type="submit" className="bg-[var(--brand)] hover:bg-[var(--brand-strong)] text-white font-semibold rounded-lg px-4 py-2 transition-colors duration-200">Save Changes</button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}
      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20">
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-sm w-full">
            <h2 className="text-lg font-bold mb-4 text-red-600 flex items-center gap-2">
              <Trash2 className="w-6 h-6 text-red-600" />
              Confirm Delete
            </h2>
            <p className="mb-6 text-gray-700">Are you sure you want to delete this employee? This action cannot be undone.</p>
            <div className="flex justify-end gap-3">
              <button className="px-4 py-2 rounded bg-gray-200 hover:bg-gray-300 text-gray-700 font-semibold" onClick={() => { setShowDeleteConfirm(false); setDeleteEmpId(null); }}>Cancel</button>
              <button className="px-4 py-2 rounded bg-red-600 hover:bg-red-700 text-white font-semibold" onClick={() => handleDeleteEmployee(deleteEmpId)}>Delete</button>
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
          <SideMenu username={`${user?.firstName || ""} ${user?.lastName || ""}`.trim() || "Employee"} />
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
            <SideMenu mobileOverlay={true} username={`${user?.firstName || ""} ${user?.lastName || ""}`.trim() || "Employee"} />
          </div>
        )}
        {/* Main content area */}
        <div
          className="flex-1 min-w-0 flex flex-col min-h-screen transition-all duration-300"
          style={{ marginLeft: getContentMarginLeft() }}
        >
          {/* Header */}
          <Header
            ref={headerRef}
            onMobileSidebarToggle={handleMobileSidebarToggle}
            mobileSidebarOpen={mobileSidebarOpen}
            username={`${user?.firstName || ""} ${user?.lastName || ""}`.trim() || "Employee"}
            companyName={user?.company || "company name"}
          />
          <main
            className="transition-all duration-300 px-4 sm:px-8 pb-10"
            style={{ marginLeft: 0, paddingTop: Math.max(headerHeight, 56) + 12 }}
          >
            <div className="max-w-6xl mx-auto">
              <PageHeader
                title="Employees"
                subtitle="Track and manage your company employees"
                actions={["HR", "Manager", "Team Lead"].includes(user?.role) && (
                  <button className={primaryBtn} onClick={() => router.push(`/register-employee?cid=${ci}`)}>
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
                    Register employee
                  </button>
                )}
              />

              <KpiStrip
                items={[
                  { label: "Total employees", value: totalEmployees },
                  { label: "Active", value: activeEmployees, tone: "success" },
                  { label: "Inactive", value: inactiveEmployees, tone: inactiveEmployees ? "warn" : undefined },
                ]}
              />

              <Toolbar>
                <SearchInput
                  placeholder="Search by name, email or ID"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                />
                <select className={selectCls} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                  <option value="">All statuses</option>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                  <option value="Pending">Pending</option>
                  <option value="Terminated">Terminated</option>
                  <option value="Employment Cancelled">Employment Cancelled</option>
                </select>
              </Toolbar>

              <div className={tableWrap}>
                <div className="hidden overflow-x-auto sm:block">
                  <table className={tableCls}>
                    <thead className={theadCls}>
                      <tr>
                        <th className={`${thCls} w-12`}>#</th>
                        <th className={thCls}>Employee</th>
                        <th className={thCls}>Employee ID</th>
                        <th className={thCls}>Role</th>
                        <th className={thCls}>Status</th>
                        <th className={thCls}>Joined</th>
                        <th className={`${thCls} text-right`}>Actions</th>
                      </tr>
                    </thead>
                    <tbody className={tbodyCls}>
                      {filteredEmployees.length === 0 ? (
                        <EmptyRow colSpan={7}>No employees found.</EmptyRow>
                      ) : (
                        filteredEmployees.map((emp) => (
                          <tr key={emp.id} className={`${rowCls} cursor-pointer`} onClick={() => handleViewEmployee(emp)}>
                            <td className={`${tdCls} text-gray-400 tabular-nums`}>{emp.sNo}</td>
                            <td className={tdCls}>
                              <div className="flex items-center gap-3">
                                <Avatar src={emp.photo} name={`${emp.firstName || ""} ${emp.lastName || ""}`} />
                                <div className="min-w-0">
                                  <div className="truncate font-medium text-gray-900">{emp.firstName} {emp.lastName}</div>
                                  <div className="truncate text-xs text-gray-500">{emp.email}</div>
                                </div>
                              </div>
                            </td>
                            <td className={tdCls}>
                              <button
                                type="button"
                                className="rounded px-1 font-mono text-xs text-gray-700 hover:bg-gray-100"
                                onClick={e => { e.stopPropagation(); handleCopyEmployeeId(emp.employeeId || emp.id); }}
                                title="Click to copy Employee ID"
                              >
                                {emp.employeeId || emp.id}
                              </button>
                            </td>
                            <td className={tdCls}>
                              <span className="mr-2">{emp.role}</span>
                              
                            </td>
                            <td className={tdCls}><Chip tone={statusTone(emp.status || "Inactive")}>{emp.status || "Inactive"}</Chip></td>
                            <td className={`${tdCls} text-gray-500`}>{emp.dateJoined}</td>
                            {(
                              <td className={`${tdCls} text-right`} onClick={e => e.stopPropagation()}>
                                <IconBtn title="Edit employee" onClick={() => handleEditEmployee(emp)}><Pen /></IconBtn>
                                <IconBtn danger title="Delete employee" onClick={() => { setDeleteEmpId(emp.id); setShowDeleteConfirm(true); }}><Trash2 /></IconBtn>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {/* Mobile list */}
                <div className="divide-y divide-gray-100 sm:hidden">
                  {filteredEmployees.length === 0 ? (
                    <div className="py-10 text-center text-sm text-gray-400">No employees found.</div>
                  ) : (
                    filteredEmployees.map((emp) => (
                      <div key={emp.id} className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-gray-50" onClick={() => handleViewEmployee(emp)}>
                        <Avatar src={emp.photo} name={`${emp.firstName || ""} ${emp.lastName || ""}`} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-gray-900">{emp.firstName} {emp.lastName}</span>
                            
                          </div>
                          <div className="truncate text-xs text-gray-500">{emp.role} · {emp.employeeId || emp.id}</div>
                        </div>
                        <Chip tone={statusTone(emp.status || "Inactive")}>{emp.status || "Inactive"}</Chip>
                        {(
                          <div className="flex" onClick={e => e.stopPropagation()}>
                            <IconBtn title="Edit employee" onClick={() => handleEditEmployee(emp)}><Pen /></IconBtn>
                            <IconBtn danger title="Delete employee" onClick={() => { setDeleteEmpId(emp.id); setShowDeleteConfirm(true); }}><Trash2 /></IconBtn>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </main>
        </div>
      </div>
    </>
  );
}

export default function Employees() {
  return (
    <SidebarProvider>
      <EmployeesContent />
    </SidebarProvider>
  );
}
