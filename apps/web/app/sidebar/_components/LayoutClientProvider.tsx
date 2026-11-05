"use client"

import { SessionProvider } from 'next-auth/react';
import React from 'react';

interface LayoutClientProviderProps {
  session: any;
  children: React.ReactNode;
}

const LayoutClientProvider = ({ session, children }: LayoutClientProviderProps) => {
  return <SessionProvider session={session}>{children}</SessionProvider>;
};

export default LayoutClientProvider;
