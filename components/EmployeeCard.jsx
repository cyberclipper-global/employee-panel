import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import useStoreEmployees from '../hooks/useStoreEmployees';
import useDataSyncToAdmin from '../hooks/useDataSyncToAdmin';
import { FiCopy } from "react-icons/fi";

const EmployeeCard = ({ user }) => {
  // Format date if it exists
  const formatDate = (dateValue) => {
    if (!dateValue) return 'N/A';
    // Handle Firestore timestamp objects
    const date = dateValue.seconds
      ? new Date(dateValue.seconds * 1000)
      : new Date(dateValue);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  };

  const [previewImage, setPreviewImage] = useState(user?.photo || null);
  const [isUploading, setIsUploading] = useState(false);
  const [notification, setNotification] = useState({ show: false, message: "", type: "success" });
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  
  // Get employee hook with companyId
  const employeesHook = useStoreEmployees(user?.companyId);
  
  // Get data sync hook
  const dataSyncHook = useDataSyncToAdmin();
  
  // Auto-hide notification after 3 seconds
  useEffect(() => {
    if (notification.show) {
      const timer = setTimeout(() => {
        setNotification({ show: false, message: "", type: "success" });
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [notification.show]);

  if (!user) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(user.id || "");
    setNotification({ show: true, message: "Employee ID copied!", type: "success" });
  };

  const handleImageUpload = async (file) => {
    if (!file) return;

    // Validate file size (500KB limit)
    if (file.size > 500 * 1024) {
      setNotification({ show: true, message: 'Image size exceeds 500KB. Please upload a smaller image.', type: "error" });
      return;
    }

    // Validate file type
    if (!file.type.startsWith('image/')) {
      setNotification({ show: true, message: 'Please upload a valid image file.', type: "error" });
      return;
    }

    setIsUploading(true);

    try {
      // Convert image to base64 data URL
      const reader = new FileReader();
      reader.onload = async (event) => {
        const base64Image = event.target.result;
        
        // Update preview with the base64 image
        setPreviewImage(base64Image);
        
        // Update employee data in Firestore
        if (user.companyId && user.id) {
          await employeesHook.updateEmployee(user.id, {
            photo: base64Image
          });
          
          // Sync to admin panel
          await dataSyncHook.syncToAdmin({
            companyId: user.companyId,
            collectionName: 'employees',
            documentId: user.id,
            data: {
              photo: base64Image
            },
            operation: 'set'
          });
        }
        
        setNotification({ show: true, message: 'Profile image updated successfully!', type: "success" });
        setIsUploading(false);
      };
      
      reader.onerror = (error) => {
        console.error('Error reading file:', error);
        setNotification({ show: true, message: 'Error reading image file. Please try again.', type: "error" });
        setIsUploading(false);
      };
      
      reader.readAsDataURL(file);
    } catch (error) {
      console.error('Error uploading image:', error);
      setNotification({ show: true, message: 'Error uploading image. Please try again.', type: "error" });
      setIsUploading(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200/80 bg-white">
      {/* Notification Popup */}
      {notification.show && (
        <div className={`fixed top-8 left-1/2 transform -translate-x-1/2 z-50 transition-all duration-300 ${notification.type === 'success' ? 'bg-[var(--brand-active)]' : 'bg-red-600'} text-white px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium flex items-center gap-2 animate-slideDown`}>
          {notification.type === 'success' ? (
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-white">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          ) : (
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-white">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          )}
          {notification.message}
        </div>
      )}
      <dl className="grid grid-cols-2 gap-px bg-gray-100 sm:grid-cols-5">
        <div className="min-w-0 bg-white px-4 py-3">
          <dt className="text-xs text-gray-500">Employee ID</dt>
          <dd className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-gray-900">
            <span className="truncate font-mono">{user.id}</span>
            <button type="button" className="shrink-0 rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700" onClick={handleCopy} title="Copy Employee ID">
              <FiCopy size={14} />
            </button>
          </dd>
        </div>
        <div className="min-w-0 bg-white px-4 py-3">
          <dt className="text-xs text-gray-500">Role</dt>
          <dd className="mt-0.5 truncate text-sm font-medium text-gray-900" title={[user.role, user.department].filter(Boolean).join(' · ')}>{[user.role || 'Employee', user.department].filter(Boolean).join(' · ')}</dd>
        </div>
        <div className="min-w-0 bg-white px-4 py-3">
          <dt className="text-xs text-gray-500">Email</dt>
          <dd className="mt-0.5 truncate text-sm font-medium text-gray-900" title={user.email}>{user.email || 'N/A'}</dd>
        </div>
        <div className="min-w-0 bg-white px-4 py-3">
          <dt className="text-xs text-gray-500">Company</dt>
          <dd className="mt-0.5 truncate text-sm font-medium text-gray-900">{user.companyName || 'CyberClipper'}</dd>
        </div>
        <div className="col-span-2 min-w-0 bg-white px-4 py-3 sm:col-span-1">
          <dt className="text-xs text-gray-500">Date joined</dt>
          <dd className="mt-0.5 truncate text-sm font-medium text-gray-900">{formatDate(user.dateJoined)}</dd>
        </div>
      </dl>
    </div>
  );
};

export default EmployeeCard;
