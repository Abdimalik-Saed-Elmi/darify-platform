'use client';

import ResetPasswordForm from '../components/ResetPasswordForm';
import { useSearchParams } from 'next/navigation';

export default function ResetPasswordPage() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-100">
      {/* <div className="p-6 bg-white rounded-2xl shadow-xl w-full max-w-md"> */}
        {/* <h2 className="text-2xl font-bold text-center mb-4">Reset Password</h2> */}
        {token ? (
          <ResetPasswordForm token={token} />
        ) : (
          <p className="text-red-600 text-center">Invalid or missing token.</p>
        )}
      {/* </div> */}
    </div>
  );
}
