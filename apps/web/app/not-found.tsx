"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { 
  Home, 
  Compass,
  Cloud,
  Search,
  RefreshCcw,
  Stars
} from 'lucide-react';
import Image from 'next/image';

const NotFoundPage = () => {
  const [mounted, setMounted] = useState(false);
  const [searchValue, setSearchValue] = useState('');
  const [isHovering, setIsHovering] = useState(false);
  const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 });

  useEffect(() => {
    setMounted(true);
    
    const handleMouseMove = (e: any) => {
      setMousePosition({ x: e.clientX, y: e.clientY });
    };

    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, []);

  if (!mounted) {
    return null;
  }

  return (
    <div className="min-h-screen relative overflow-hidden bg-gradient-to-br from-blue-900 via-indigo-900 to-purple-900">
      {/* Parallax Stars */}
      <div className="absolute inset-0 opacity-70">
        {[...Array(50)].map((_, i) => (
          <div 
            key={i}
            className="absolute rounded-full bg-white animate-twinkle"
            style={{
              top: `${Math.random() * 100}%`,
              left: `${Math.random() * 100}%`,
              width: `${Math.random() * 3 + 1}px`,
              height: `${Math.random() * 3 + 1}px`,
              animationDelay: `${Math.random() * 5}s`,
              animationDuration: `${Math.random() * 5 + 3}s`,
            }}
          />
        ))}
      </div>
      
      {/* Animated Clouds */}
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute top-20 left-10 animate-float">
          <Cloud className="h-16 w-16 text-white/20" />
        </div>
        <div className="absolute top-32 right-20 animate-float-slow">
          <Cloud className="h-12 w-12 text-white/15" />
        </div>
        <div className="absolute top-16 right-1/3 animate-float-slower">
          <Cloud className="h-20 w-20 text-white/20" />
        </div>
        <div className="absolute bottom-20 left-1/4 animate-float">
          <Cloud className="h-14 w-14 text-white/15" />
        </div>
      </div>

      {/* Main Content */}
      <div className="relative z-10 flex items-center justify-center min-h-screen px-4">
        <div 
          className="max-w-3xl w-full text-center"
          style={{
            transform: isHovering ? 
              `translate(${(mousePosition.x - window.innerWidth / 2) / 50}px, ${(mousePosition.y - window.innerHeight / 2) / 50}px)` : 
              'none',
            transition: 'transform 0.2s ease-out'
          }}
          onMouseEnter={() => setIsHovering(true)}
          onMouseLeave={() => setIsHovering(false)}
        >
          {/* Logo with orbit effect */}
          <div className="mb-8 relative">
            <div className="absolute inset-0 rounded-full bg-gradient-to-r from-blue-500/20 to-purple-500/20 animate-spin-slow blur-xl"></div>
            <div className="relative transform hover:scale-105 transition-transform duration-300">
              <Image
                width={200}
                height={200}
                src="/logo.png"
                alt="SkyProperty Logo"
                className="h-24 w-auto mx-auto drop-shadow-xl brightness-110 contrast-110"
                priority
              />
            </div>
          </div>

          {/* 404 Number with enhanced effects */}
          <div className="mb-8">
            <h1 className="text-9xl md:text-[10rem] font-extrabold bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-600 bg-clip-text text-transparent drop-shadow-lg animate-pulse" 
                style={{ textShadow: '0 0 30px rgba(59, 130, 246, 0.5)' }}>
              404
            </h1>
            <div className="flex justify-center items-center mt-4">
              <div className="h-1 w-48 bg-gradient-to-r from-cyan-400 to-purple-600 rounded-full animate-pulse"></div>
            </div>
          </div>

          {/* Enhanced Error Message Card */}
          <Card className="mb-12 bg-white/10 backdrop-blur-lg border-white/10 shadow-2xl hover:shadow-indigo-500/20 transition-all duration-300">
            <CardContent className="p-8">
              <div className="flex justify-center mb-6">
                <div className="p-5 bg-gradient-to-r from-indigo-500/20 to-purple-500/20 rounded-full shadow-inner">
                  <Compass className="h-14 w-14 text-cyan-400 animate-spin" style={{ animationDuration: '8s' }} />
                </div>
              </div>
              
              <h2 className="text-4xl md:text-5xl font-bold text-white mb-6">
                <span className="bg-gradient-to-r from-cyan-400 to-purple-500 bg-clip-text text-transparent">Navigation Error</span>
              </h2>
              
              <p className="text-xl text-blue-100/90 mb-8 max-w-2xl mx-auto leading-relaxed">
                The destination you're seeking seems to be outside our flight path. This page may have been moved, deleted, or never existed.
              </p>
              
              {/* Search bar */}
              <div className="relative max-w-md mx-auto mb-8 group">
                <input
                  type="text"
                  value={searchValue}
                  onChange={(e) => setSearchValue(e.target.value)}
                  placeholder="Try searching for what you need..."
                  className="w-full px-6 py-4 rounded-full bg-white/10 backdrop-blur-sm border border-white/10 text-white placeholder-blue-200/50 focus:outline-none focus:ring-2 focus:ring-blue-400/50 transition-all duration-300"
                />
                <div className="absolute right-3 top-1/2 transform -translate-y-1/2">
                  <Button size="icon" variant="ghost" className="text-blue-300 hover:text-blue-100 hover:bg-blue-500/20">
                    <Search className="h-5 w-5" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Action Buttons */}
          <div className="flex flex-wrap justify-center gap-4">
            <Link href="/">
              <Button 
                size="lg" 
                className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white px-8 py-6 rounded-full shadow-lg shadow-blue-500/25 hover:shadow-xl hover:shadow-blue-600/30 transition-all duration-300 transform hover:scale-105"
              >
                <Home className="h-5 w-5 mr-2" />
                Return Home
              </Button>
            </Link>
            
            <Button 
              size="lg" 
              className="bg-white/10 backdrop-blur-sm border border-white/10 text-white hover:bg-white/20 px-8 py-6 rounded-full shadow-lg transition-all duration-300 transform hover:scale-105"
              onClick={() => window.history.back()}
            >
              <RefreshCcw className="h-5 w-5 mr-2" />
              Go Back
            </Button>
          </div>
          
          {/* Star decoration */}
          <div className="absolute bottom-10 right-10 text-white/20 animate-pulse">
            <Stars className="h-20 w-20" />
          </div>
        </div>
      </div>
    </div>
  );
};

export default NotFoundPage;
