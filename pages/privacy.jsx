import React from "react";

const Privacy = () => (
  <div className="min-h-screen bg-[#f8f9fa] text-gray-400 py-12 px-4 font-manrope">
    <div className="max-w-3xl mx-auto bg-white rounded-xl shadow-lg p-8">
      <h1 className="text-3xl font-extrabold text-[var(--brand-bright)] mb-4">Privacy Policy</h1>
      <div className="text-gray-500 text-sm mb-8">Last updated: July 8, 2024</div>
      <section className="mb-6">
        <h2 className="text-xl font-bold text-[#22223b] mb-2">1. Introduction</h2>
        <p>This Privacy Policy explains how Cyber Clipper Admin Panel collects, uses, and protects your information when you use our services.</p>
      </section>
      <section className="mb-6">
        <h2 className="text-xl font-bold text-[#22223b] mb-2">2. Information Collection</h2>
        <p>We may collect personal information such as your name, email, company details, and usage data when you register or use our platform.</p>
      </section>
      <section className="mb-6">
        <h2 className="text-xl font-bold text-[#22223b] mb-2">3. Use of Information</h2>
        <p>Your information is used to provide and improve our services, communicate with you, and ensure the security of our platform.</p>
      </section>
      <section className="mb-6">
        <h2 className="text-xl font-bold text-[#22223b] mb-2">4. Data Security</h2>
        <p>We implement reasonable security measures to protect your data. However, no method of transmission over the Internet is 100% secure.</p>
      </section>
      <section className="mb-6">
        <h2 className="text-xl font-bold text-[#22223b] mb-2">5. Changes to Policy</h2>
        <p>We may update this Privacy Policy from time to time. Updates will be posted on this page with an updated date.</p>
      </section>
      <section>
        <h2 className="text-xl font-bold text-[#22223b] mb-2">6. Contact Us</h2>
        <p>If you have any questions about this Privacy Policy, please contact us at <a href="mailto:contact@cyberclipper.com" className="text-[var(--brand-bright)] underline">contact@cyberclipper.com</a>.</p>
      </section>
    </div>
  </div>
);

export default Privacy; 