"use client";

import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { 
  Settings, 
  Bell, 
  Shield, 
  Palette,
  Moon,
  Sun,
  Smartphone,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Save,
  RefreshCw,
  CheckCircle
} from 'lucide-react';
import { toast } from 'sonner';
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from '@/lib/password-rules';

const SettingsPage = () => {
  const [darkMode, setDarkMode] = useState(false);
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const handlePasswordChange = () => {
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match');
      return;
    }
    if (newPassword.length < PASSWORD_MIN) {
      toast.error(PASSWORD_TOO_SHORT);
      return;
    }
    toast.success('Password updated successfully!');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  const handleSaveSettings = () => {
    toast.success('Settings saved successfully!');
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold text-[#333333]">
            Settings
          </h1>
          <p className="text-gray-600 mt-1">Manage your account preferences and security</p>
        </div>
        <Button 
          onClick={handleSaveSettings}
          className="bg-[#28a745] hover:bg-[#28a745]/90"
        >
          <Save className="h-4 w-4 mr-2" />
          Save Changes
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Message Settings */}
        <Card className="border-0 shadow-lg bg-white">
          <CardHeader className="bg-[#f8f9fa] rounded-t-lg">
            <CardTitle className="flex items-center space-x-2">
              <div className="w-8 h-8 bg-[#28a745] rounded-lg flex items-center justify-center">
                <Bell className="w-4 h-4 text-white" />
              </div>
              <span>Messages</span>
            </CardTitle>
            <CardDescription>Manage how you receive Messages</CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-6">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium text-[#333333]">Email Messages</Label>
                <p className="text-sm text-gray-500">Receive Messages via email</p>
              </div>
              <Switch
                checked={emailNotifications}
                onCheckedChange={setEmailNotifications}
              />
            </div>
          </CardContent>
        </Card>

        {/* Appearance Settings */}
        <Card className="border-0 shadow-lg bg-white">
          <CardHeader className="bg-[#f8f9fa] rounded-t-lg">
            <CardTitle className="flex items-center space-x-2">
              <div className="w-8 h-8 bg-[#28a745] rounded-lg flex items-center justify-center">
                <Palette className="w-4 h-4 text-white" />
              </div>
              <span>Appearance</span>
            </CardTitle>
            <CardDescription>Customize your interface</CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-6">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium text-[#333333]">Dark Mode</Label>
                <p className="text-sm text-gray-500">Switch to dark theme</p>
              </div>
              <Switch
                checked={darkMode}
                onCheckedChange={setDarkMode}
              />
            </div>
          </CardContent>
        </Card>

        {/* Security Settings */}
        <Card className="border-0 shadow-lg bg-white lg:col-span-2">
          <CardHeader className="bg-[#f8f9fa] rounded-t-lg">
            <CardTitle className="flex items-center space-x-2">
              <div className="w-8 h-8 bg-[#28a745] rounded-lg flex items-center justify-center">
                <Shield className="w-4 h-4 text-white" />
              </div>
              <span>Security</span>
            </CardTitle>
            <CardDescription>Manage your account security settings</CardDescription>
          </CardHeader>
          <CardContent className="p-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div>
                  <Label htmlFor="currentPassword" className="text-sm font-medium text-[#333333]">Current Password</Label>
                  <Input
                    id="currentPassword"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="newPassword" className="text-sm font-medium text-[#333333]">New Password</Label>
                  <div className="relative mt-1">
                    <Input
                      id="newPassword"
                      type={showPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <Label htmlFor="confirmPassword" className="text-sm font-medium text-[#333333]">Confirm New Password</Label>
                  <Input
                    id="confirmPassword"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <Button 
                  onClick={handlePasswordChange}
                  className="bg-[#28a745] hover:bg-[#28a745]/90"
                >
                  <Lock className="h-4 w-4 mr-2" />
                  Update Password
                </Button>
              </div>
              <div className="space-y-4">
                <div className="p-4 bg-[#f8f9fa] rounded-lg">
                  <h4 className="font-medium text-[#333333] mb-2">Password Requirements</h4>
                  <ul className="text-sm text-gray-600 space-y-1">
                    <li>• At least {PASSWORD_MIN} characters long</li>
                    <li>• Contains uppercase and lowercase letters</li>
                    <li>• Contains at least one number</li>
                    <li>• Contains at least one special character</li>
                  </ul>
                </div>
                <div className="p-4 bg-[#f8f9fa] rounded-lg">
                  <h4 className="font-medium text-[#333333] mb-2">Security Tips</h4>
                  <ul className="text-sm text-gray-600 space-y-1">
                    <li>• Never share your password</li>
                    <li>• Use a unique password for each account</li>
                    <li>• Enable two-factor authentication if available</li>
                    <li>• Regularly update your password</li>
                  </ul>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Account Information */}
        <Card className="border-0 shadow-lg bg-white lg:col-span-2">
          <CardHeader className="bg-[#f8f9fa] rounded-t-lg">
            <CardTitle className="flex items-center space-x-2">
              <div className="w-8 h-8 bg-[#28a745] rounded-lg flex items-center justify-center">
                <Settings className="w-4 h-4 text-white" />
              </div>
              <span>Account Information</span>
            </CardTitle>
            <CardDescription>Your account details and preferences</CardDescription>
          </CardHeader>
          <CardContent className="p-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="p-4 bg-[#f8f9fa] rounded-lg">
                <div className="flex items-center space-x-3">
                  <div className="w-8 h-8 bg-[#28a745]/10 rounded-lg flex items-center justify-center">
                    <Mail className="w-4 h-4 text-[#28a745]" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#333333]">Email Verified</p>
                    <Badge className="bg-green-100 text-green-700 border-green-200">
                      <CheckCircle className="w-3 h-3 mr-1" />
                      Verified
                    </Badge>
                  </div>
                </div>
              </div>
              <div className="p-4 bg-[#f8f9fa] rounded-lg">
                <div className="flex items-center space-x-3">
                  <div className="w-8 h-8 bg-[#28a745]/10 rounded-lg flex items-center justify-center">
                    <Smartphone className="w-4 h-4 text-[#28a745]" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#333333]">Phone Verified</p>
                    <Badge className="bg-green-100 text-green-700 border-green-200">
                      <CheckCircle className="w-3 h-3 mr-1" />
                      Verified
                    </Badge>
                  </div>
                </div>
              </div>
              <div className="p-4 bg-[#f8f9fa] rounded-lg">
                <div className="flex items-center space-x-3">
                  <div className="w-8 h-8 bg-[#28a745]/10 rounded-lg flex items-center justify-center">
                    <Shield className="w-4 h-4 text-[#28a745]" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#333333]">Account Status</p>
                    <Badge className="bg-[#28a745] text-white">
                      <CheckCircle className="w-3 h-3 mr-1" />
                      Active
                    </Badge>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default SettingsPage; 