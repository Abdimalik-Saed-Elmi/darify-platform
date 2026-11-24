import Layout from '@/app/sidebar/_components/Layout';
import React from 'react';

const GlobalLayout = ({ children }: { children: React.ReactNode }) => {
    return (
       <Layout>
            {children}
        </Layout>
    );
};

export default GlobalLayout;
