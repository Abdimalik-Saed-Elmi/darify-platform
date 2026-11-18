import Layout from '@/app/sidebar/_components/Layout';
import React from 'react';

const AdminLayout = ({ children }: { children: React.ReactNode }) => {
    return (
       <Layout chrome="client">
            {children}
        </Layout>
    );
};

export default AdminLayout;
