import React, { useState, useRef, useEffect, useMemo } from "react";
import SideMenu from "../components/sidemenu";
import Header from "../components/header";
import AssignTaskModal from "../components/AssignTaskModal";
import InternTasksModal from "../components/InternTasksModal";
import { useSidebar } from "../context/SidebarContext";
import { useRouter } from "next/router";
import { useUserInfo } from "../context/UserInfoContext";
import Loader from "../loader/Loader";
import Head from "next/head";
import { Pen, Trash2, Plus, CheckCircle, Clock, AlertCircle, Eye, Edit } from "lucide-react";
import useFetchAssignedTasks from "../hooks/useFetchAssignedTasks";

import { PageHeader, KpiStrip, Toolbar, SearchInput, Segmented, primaryBtn } from "../components/ui/saas";
import { decryptToken } from "../utils/session";



export default function AssignTasksPage() {
  const { isOpen } = useSidebar();
  const router = useRouter();
  const { token } = router.query;
  const { ci, aid } = useMemo(() => decryptToken(token), [token]);
  const { user, loading: userLoading } = useUserInfo();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(72);
  const headerRef = useRef(null);
  const [assigneeType, setAssigneeType] = useState("intern"); 
  const [notification, setNotification] = useState({
    show: false,
    message: "",
    color: "green",
  });
  const [internOptions, setInternOptions] = useState([]); 
  const [selectedInternIds, setSelectedInternIds] = useState([]); // chosen interns
  const [showInternDropdown, setShowInternDropdown] = useState(false); // dropdown visibility
  const [isSubmitting, setIsSubmitting] = useState(false); // loading state for form submission
  const [showAddTaskModal, setShowAddTaskModal] = useState(false);
  const [selectedTask, setSelectedTask] = useState(null);
  const [showInternTasksModal, setShowInternTasksModal] = useState(false);
  const [selectedIntern, setSelectedIntern] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [taskView, setTaskView] = useState('assigned'); // 'assigned' or 'submitted'
  
  // Fetch assigned tasks
  const { pendingTasks: assignedPendingTasks, completedTasks: assignedCompletedTasks, loading: tasksLoading, error: tasksError, refetch: refetchTasks } = useFetchAssignedTasks(ci, aid);
  
  // Filter tasks based on search query and task view
  const sourceTasks = taskView === 'submitted' ? assignedCompletedTasks : assignedPendingTasks;
  const filteredTasks = sourceTasks.filter(task => {
    // First filter by task view (assigned = pending, submitted = completed)
    if (taskView === 'assigned' && task.status !== 'pending') return false;
    if (taskView === 'submitted' && task.status !== 'completed') return false;
    
    // Then filter by search query
    if (!searchQuery.trim()) return true;
    
    const query = searchQuery.toLowerCase().trim();
    const internName = (task.internName || '').toLowerCase();
    const internEmail = (task.internEmail || '').toLowerCase();
    
    return internName.includes(query) || internEmail.includes(query);
  });

  // Group tasks by intern
  const groupedTasksByIntern = useMemo(() => {
    const grouped = {};
    
    filteredTasks.forEach(task => {
      const internId = task.internId;
      if (!grouped[internId]) {
        grouped[internId] = {
          internId,
          internName: task.internName || `Intern ${internId}`,
          internEmail: task.internEmail || `intern${internId}@company.com`,
          internRole: task.internRole || "Intern",
          tasks: [],
          totalTasks: 0,
          pendingTasks: 0,
          completedTasks: 0
        };
      }
      
      grouped[internId].tasks.push(task);
      grouped[internId].totalTasks++;
      
      if (task.status === 'pending') {
        grouped[internId].pendingTasks++;
      } else if (task.status === 'completed') {
        grouped[internId].completedTasks++;
      }
    });
    
    return Object.values(grouped);
  }, [filteredTasks]);

  // Handle mobile sidebar
  const handleMobileSidebarToggle = () => {
    setMobileSidebarOpen(!mobileSidebarOpen);
  };

  const handleMobileSidebarClose = () => {
    setMobileSidebarOpen(false);
  };

  // Get content margin based on sidebar state
  const getContentMarginLeft = () => {
    if (typeof window !== "undefined" && window.innerWidth < 640) {
      return 0;
    }
    return isOpen ? 232 : 64;
  };

  // Redirect if no token/credentials
  useEffect(() => {
    if (router.isReady && (!ci || !aid)) {
      router.replace("/auth/login");
    }
  }, [router.isReady, ci, aid]);

  // Update header height on resize
  useEffect(() => {
    const updateHeaderHeight = () => {
      if (headerRef.current) {
        setHeaderHeight(headerRef.current.offsetHeight);
      }
    };

    window.addEventListener("resize", updateHeaderHeight);
    updateHeaderHeight();

    return () => window.removeEventListener("resize", updateHeaderHeight);
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (showInternDropdown && !event.target.closest('.intern-dropdown')) {
        setShowInternDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showInternDropdown]);
  
  /* Fetch interns once companyId is available */
  useEffect(() => {
    const fetchInterns = async () => {
      console.log("Fetching interns for company");
      if (!ci) {
        console.log("No company ID available, skipping fetch");
        return;
      }
      try {
        const response = await fetch('/api/interns/fetchInterns', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ companyId: ci }),
        });
        
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        console.log("API response received successfully");
        
        const opts = (data.interns || []).map((intern) => {
          return { 
            id: intern.id, 
            name: `${intern.firstName || ""} ${intern.lastName || ""}`.trim() || "Unnamed",
            email: intern.email || ""
          };
        });
        console.log("Processed intern options successfully");
        setInternOptions(opts);
      } catch (error) {
        // Error fetching interns
      }
    };
    fetchInterns();
  }, [ci]);

  // Handle form submission from modal
  const handleAddTask = async (taskData) => {
    try {
      setIsSubmitting(true);

      // Find intern details from internOptions
      let internDetails = { name: '', email: '' };
      if (taskData.internId) {
        const foundIntern = internOptions.find(opt => opt.id === taskData.internId);
        if (foundIntern) {
          internDetails.name = foundIntern.name;
          internDetails.email = foundIntern.email || '';
        }
      }

      const assignmentData = {
        title: taskData.taskName,
        description: taskData.description,
        department: taskData.category,
        dueDate: taskData.dueDate,
        priority: taskData.priority,
        links: taskData.links || [],
        messageToIntern: taskData.messageToIntern || "",
        assignedAt: new Date().toISOString(),
        employeeId: aid,
        employeeName: user ? `${user.firstName || ""} ${user.lastName || ""}`.trim() : "Unknown Employee",
        assignedByRole: "Employee",
        internName: internDetails.name,
        internEmail: internDetails.email
      };

      // Determine selected intern IDs based on task data (intern-only)
      const selectedInternIds = taskData.internId ? [taskData.internId] : [];

      // Call the API endpoint for all three databases
      const response = await fetch('/api/AssignedTasks/createAssignment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          companyId: ci,
          assignmentData,
          selectedInternIds
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to create assignment');
      }

      const result = await response.json();
      
      setNotification({
        show: true,
        message: result.message || "Assignment created successfully!",
        color: "green",
      });

      // Close modal and reset state
      setShowAddTaskModal(false);
      setSelectedTask(null);
      
      // Refetch tasks to show the new assignment
      await refetchTasks();

    } catch (err) {
      setNotification({
        show: true,
        message: "Error: " + err.message,
        color: "red",
      });
    } finally {
      setIsSubmitting(false);
    }

    // Hide notification after 5 seconds
    setTimeout(() => {
      setNotification({ show: false, message: "", color: "green" });
    }, 5000);
  };

  // Debug gloading state
        // Loading state check
  
  // Temporarily allow rendering without user to debug
  if (!ci) {
    console.log("Showing loader because: no company ID");
    return <Loader />;
  }
  
  // If user is still loading, show a simpler loading state
  if (userLoading) {
    console.log("User is still loading, showing simple loader");
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading user data...</p>
        </div>
      </div>
    );
  }

  const overdueCount = filteredTasks.filter((task) => {
    if (task.status === 'completed' || !task.dueDate) return false;
    return new Date(task.dueDate) < new Date();
  }).length;

  return (
    <>
             <Head>
         <style>{`
           html,body{background-color:#fbf9f4 !important;}
           * { font-family: 'Manrope', sans-serif !important; }
         `}</style>
         <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@200;300;400;500;600;700;800&display=swap" rel="stylesheet" />
       </Head>
      {notification.show && (
        <div className={`fixed top-8 left-1/2 transform -translate-x-1/2 z-50 transition-all duration-300 ${notification.color === 'green' ? 'bg-green-500' : 'bg-gradient-to-r from-red-500 to-pink-500'} text-white px-7 py-3 rounded-xl shadow-xl font-semibold flex items-center gap-2 text-lg animate-slideDown`}>
          {notification.color === 'green' && (
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-white">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          )}
          {notification.message}
        </div>
      )}

                           {/* Assign Task Modal */}
        <AssignTaskModal
          key={selectedTask?.documentId || 'new-task'}
          open={showAddTaskModal}
          onClose={() => setShowAddTaskModal(false)}
          onAdd={handleAddTask}
          initialData={selectedTask}
          companyId={ci}
          isSubmitting={isSubmitting}
        />

        {/* Intern Tasks Modal */}
        <InternTasksModal
          open={showInternTasksModal}
          onClose={() => {
            setShowInternTasksModal(false);
            setSelectedIntern(null);
          }}
          intern={selectedIntern}
          companyId={ci}
          onTaskUpdated={async () => {
            // Refresh tasks and keep modal open
            await refetchTasks();
            // Refresh selectedIntern tasks from the refreshed list
            const refreshed = (assignedPendingTasks || []).find(t => t.internId === selectedIntern?.internId) || null;
            // Close edit UI by refetching and resetting selectedIntern data
            setShowInternTasksModal(true);
          }}
          onTaskDeleted={async () => {
            // Refresh tasks and close modal if no tasks left
            await refetchTasks();
            setShowInternTasksModal(false);
            setSelectedIntern(null);
          }}
        />
       

      <div className="bg-[#f7f8fa] min-h-screen flex relative">
        {/* Sidebar for desktop */}
        <div
          className="hidden sm:block fixed top-0 left-0 h-full z-40"
          style={{ width: 232 }}
        >
          <SideMenu
            username={
              user ? `${user.firstName || ""} ${user.lastName || ""}`.trim() : "Employee"
            }
          />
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
            <SideMenu
              mobileOverlay={true}
              username={
                user ? `${user.firstName || ""} ${user.lastName || ""}`.trim() : "Employee"
              }
            />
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
            username={
              user ? `${user.firstName || ""} ${user.lastName || ""}`.trim() : "Employee"
            }
            companyName={user ? (user.company || user.department) : "Department"}
          />
          <main
            className="transition-all duration-300 px-4 sm:px-8 pb-10"
            style={{ marginLeft: 0, paddingTop: headerHeight + 20 }}
          >
            <div className="max-w-6xl mx-auto">
              <PageHeader
                title="Task Assignment"
                subtitle="Assign and manage tasks for employees and interns"
                actions={(
                  <button
                    className={primaryBtn}
                    onClick={() => {
                      setSelectedTask(null);
                      setShowAddTaskModal(true);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    Assign task
                  </button>
                )}
              />

              <KpiStrip
                items={[
                  { label: "Total tasks", value: sourceTasks.length },
                  { label: "Pending", value: assignedPendingTasks.length },
                  { label: "Completed", value: assignedCompletedTasks.length, tone: "success" },
                  { label: "Overdue", value: overdueCount, tone: overdueCount ? "danger" : undefined },
                ]}
              />

              <Toolbar>
                <SearchInput
                  placeholder="Search by name or email"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <Segmented
                  value={taskView}
                  onChange={setTaskView}
                  options={[
                    { value: "assigned", label: "Assigned" },
                    { value: "submitted", label: "Submitted" },
                  ]}
                />
              </Toolbar>

              {/* Assigned Tasks Table */}
              <div className="bg-white rounded-xl overflow-hidden border border-gray-200/80">
                <div className="px-4 py-3 border-b border-gray-100 flex justify-between items-center">
                  <h3 className="text-[13px] font-semibold text-gray-900">
                    {taskView === 'assigned' ? 'Assigned Tasks (Pending)' : 'Submitted Tasks (Completed)'}
                  </h3>
                  {tasksLoading && (
                    <div className="flex items-center gap-2 text-sm text-gray-500">
                      <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
                      </svg>
                      Loading...
                    </div>
                  )}
                </div>
                
                {tasksError && (
                  <div className="p-6 text-center text-red-500">
                    <p>Error loading tasks: {tasksError}</p>
                  </div>
                )}
                
                                 {!tasksLoading && !tasksError && filteredTasks.length === 0 && (
                   <div className="p-6 text-center text-gray-500">
                     <svg className="w-12 h-12 mx-auto mb-4 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                       <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                     </svg>
                     <p>
                       {searchQuery.trim() 
                         ? `No ${taskView === 'assigned' ? 'assigned' : 'submitted'} tasks found for "${searchQuery}".` 
                         : taskView === 'assigned' 
                           ? 'No pending tasks found. All tasks are either completed or not yet assigned.'
                           : 'No completed tasks found. Tasks will appear here once they are submitted.'
                       }
                     </p>
                   </div>
                 )}
                 
                 {!tasksLoading && !tasksError && filteredTasks.length > 0 && (
                   <div className="overflow-x-auto">
                     <table className="min-w-full divide-y divide-gray-200">
                       <thead className="bg-gray-50">
                         <tr>
                           <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                             S. No.
                           </th>
                           <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                             Name
                           </th>
                           <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                             Email
                           </th>
                           <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                             Role
                           </th>
                                                       <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                              Assigned By
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                              Task Status
                            </th>
                           <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                             Actions
                           </th>
                         </tr>
                       </thead>
                                               <tbody className="bg-white divide-y divide-gray-200">
                          {groupedTasksByIntern.map((group, index) => (
                            <tr 
                              key={group.internId} 
                              className="hover:bg-gray-50 cursor-pointer"
                              onClick={() => {
                                setSelectedIntern(group);
                                setShowInternTasksModal(true);
                              }}
                            >
                              <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                                {index + 1}
                              </td>
                                                             <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                                 {group.internName}
                                 {group.totalTasks > 1 && (
                                   <sup className="inline-flex items-center justify-center w-5 h-5 bg-blue-500 text-white text-xs font-semibold rounded-full ml-1">
                                     {group.totalTasks}
                                   </sup>
                                 )}
                               </td>
                              <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                {group.internEmail}
                              </td>
                              <td className="px-6 py-4 whitespace-nowrap">
                                <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800">
                                  {group.internRole}
                                </span>
                              </td>
                                                             <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                                 {group.tasks[0]?.assignedBy || 'Unknown'}
                               </td>
                               <td className="px-6 py-4 whitespace-nowrap">
                                 <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                                   group.tasks[0]?.status === 'completed' ? 'bg-green-100 text-green-800' :
                                   group.tasks[0]?.status === 'pending' ? 'bg-yellow-100 text-yellow-800' :
                                   'bg-gray-100 text-gray-800'
                                 }`}>
                                   {group.tasks[0]?.status}
                                 </span>
                               </td>
                                                             <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                                 <div className="flex space-x-2">
                                   <div className="text-green-600">
                                     <Eye className="w-4 h-4" />
                                   </div>
                                 </div>
                               </td>
                            </tr>
                          ))}
                        </tbody>
                     </table>
                   </div>
                 )}
              </div>
            </div>
          </main>
        </div>
      </div>
    </>
  );
}
