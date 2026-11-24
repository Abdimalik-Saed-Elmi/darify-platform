'use client'
import React from 'react';
import { Maximize } from 'lucide-react';

const FullScreenButton: React.FC = () => {
    const handleFullScreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen();
        } else if (document.exitFullscreen) {
            document.exitFullscreen();
        }
    };

    return (
        <button onClick={handleFullScreen} className='hidden md:flex p-2 rounded-full hover:bg-sky-700/50 backdrop-blur-sm transition-all duration-300 hover:shadow-lg hover:shadow-sky-500/30'>
            <Maximize className='text-white hover:text-sky-200' />
        </button>
    );
};

export default FullScreenButton;
