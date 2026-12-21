"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink,
  BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Shield, Mail, User, CheckCircle, AlertCircle, Eye, EyeOff } from "lucide-react";
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from "@/lib/password-rules";

// Simple User type matching our UserController
type User = {
  id: string;
  name: string;
  email: string;
  role: string;
  password?: string;
};

// Clean form data type - only what our UserController expects
type FormData = {
  name: string;
  email: string;
  password: string;
  role: string;
};

export default function NewUserPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [showPreview, setShowPreview] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [passwordStrength, setPasswordStrength] = useState<number>(0);
  
  const [formData, setFormData] = useState<FormData>({
    name: "",
    email: "",
    password: "",
    role: "GLOBAL_ADMIN"
  });

  const [errors, setErrors] = useState<Record<string, string>>({});

  // Calculate form completion percentage
  const calculateProgress = () => {
    const requiredFields = ['name', 'email', 'password'];
    const filledFields = requiredFields.filter(field => 
      formData[field as keyof typeof formData]
    );
    return Math.floor((filledFields.length / requiredFields.length) * 100);
  };

  // Evaluate password strength based on our backend validation criteria
  const evaluatePasswordStrength = (password: string) => {
    if (!password) return 0;
    let strength = 0;
    
    // Length check
    if (password.length >= PASSWORD_MIN) strength += 30;
    if (password.length >= 12) strength += 20;
    
    // Character variety checks aligned with backend validation
    if (/[a-z]/.test(password)) strength += 10;
    if (/[A-Z]/.test(password)) strength += 15; // Required by backend
    if (/[0-9]/.test(password)) strength += 15; // Required by backend
    if (/[^A-Za-z0-9]/.test(password)) strength += 10;
    
    return Math.min(strength, 100);
  };

  const formProgress = calculateProgress();

  // Create user mutation
  const createMutation = useMutation({
    mutationFn: async (formData: FormData) => {
      // Send data exactly as expected by UserController
      const userData = {
        name: formData.name,
        email: formData.email,
        password: formData.password,
        role: formData.role
      };
      
      const response = await apiFetch('/api/v1/global/user/setup', {
        method: 'POST',
        body: JSON.stringify(userData)
      });
      
      if (!response.success) {
        throw new Error(response.error || "Failed to create user");
      }
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      toast.success("Global admin user created successfully!");
      router.push("/dashboard/global/user");
    },
    onError: (error: any) => {
      toast.error("Failed to create user");
      // Handle validation errors
      if (error.errors) {
        setErrors(error.errors);
      }
    }
  });

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    
    // Update password strength if needed
    if (name === 'password') {
      setPasswordStrength(evaluatePasswordStrength(value));
    }
    
    // Clear error when field is edited
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: "" }));
    }
  };

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};
    
    // Name validation
    if (!formData.name.trim()) {
      newErrors.name = "Name is required";
    } else if (formData.name.trim().length < 2) {
      newErrors.name = "Name must be at least 2 characters";
    }
    
    // Email validation
    if (!formData.email.trim()) {
      newErrors.email = "Email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = "Please enter a valid email address";
    }
    
    // Password validation matching backend requirements
    if (!formData.password) {
      newErrors.password = "Password is required";
    } else if (formData.password.length < PASSWORD_MIN) {
      newErrors.password = PASSWORD_TOO_SHORT;
    } else if (!/[A-Z]/.test(formData.password) && !/[0-9]/.test(formData.password)) {
      newErrors.password = "Password must contain at least one uppercase letter or number";
    }
    
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return false;
    }
    
    return true;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!validateForm()) {
      return;
    }
    
    if (!showPreview) {
      setShowPreview(true);
      return;
    }
    
    // Submit the form
    createMutation.mutate(formData);
  };

  const getPasswordStrengthColor = () => {
    if (passwordStrength < 30) return "bg-red-500";
    if (passwordStrength < 70) return "bg-yellow-500";
    return "bg-green-500";
  };

  const togglePasswordVisibility = () => {
    setShowPassword(!showPassword);
  };

  return (
    <>
      <header className="flex h-16 shrink-0 items-center gap-2 border-b">
        <div className="flex items-center gap-2 px-4 w-full">
          <Separator
            orientation="vertical"
            className="mr-2 data-[orientation=vertical]:h-4"
          />
          <Breadcrumb className="flex-1">
            <BreadcrumbList>
              <BreadcrumbItem className="hidden md:block">
                <BreadcrumbLink href="/dashboard">Dashboard</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="hidden md:block" />
              <BreadcrumbItem>
                <BreadcrumbLink href="/dashboard/global/user">Users</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="hidden md:block" />
              <BreadcrumbItem>
                <BreadcrumbPage>New Global Admin</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          
          <div className="hidden md:flex items-center gap-3">
            <Progress value={formProgress} className="w-32 h-2" />
            <span className="text-sm text-muted-foreground">{formProgress}% complete</span>
          </div>
        </div>
      </header>
      
      <div className="flex flex-1 flex-col gap-4 p-4 md:p-8">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          <div className="max-w-3xl mx-auto">
            <Card className="border shadow-lg">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Shield className="h-8 w-8 text-primary" />
                  <div>
                    <CardTitle className="text-2xl">Create Global Administrator</CardTitle>
                    <CardDescription>Create a new user with full system access and administrative privileges.</CardDescription>
                  </div>
                </div>
              </CardHeader>
              
              <CardContent>
                {!showPreview ? (
                  <form id="userForm" onSubmit={handleSubmit} className="space-y-6">
                    {/* Role Display */}
                    <div className="bg-primary/10 p-4 rounded-lg border border-primary/20">
                      <div className="flex items-center gap-3">
                        <Shield className="h-5 w-5 text-primary" />
                        <div>
                          <h3 className="font-semibold text-primary">Global Administrator</h3>
                          <p className="text-sm text-muted-foreground">Full system access with all administrative privileges</p>
                        </div>
                        <Badge variant="default" className="ml-auto">GLOBAL_ADMIN</Badge>
                      </div>
                    </div>
                    
                    {/* Form Fields */}
                    <div className="space-y-4">
                      {/* Name Field */}
                      <div className="space-y-2">
                        <Label htmlFor="name" className="flex items-center gap-2">
                          <User className="h-4 w-4" />
                          Full Name *
                        </Label>
                        <Input
                          id="name"
                          name="name"
                          value={formData.name}
                          onChange={handleInputChange}
                          placeholder="Enter full name"
                          className={errors.name ? "border-red-500" : ""}
                        />
                        {errors.name && (
                          <p className="text-red-500 text-sm flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" />
                            {errors.name}
                          </p>
                        )}
                      </div>

                      {/* Email Field */}
                      <div className="space-y-2">
                        <Label htmlFor="email" className="flex items-center gap-2">
                          <Mail className="h-4 w-4" />
                          Email Address *
                        </Label>
                        <Input
                          id="email"
                          name="email"
                          type="email"
                          value={formData.email}
                          onChange={handleInputChange}
                          placeholder="admin@example.com"
                          className={errors.email ? "border-red-500" : ""}
                        />
                        {errors.email && (
                          <p className="text-red-500 text-sm flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" />
                            {errors.email}
                          </p>
                        )}
                      </div>

                      {/* Password Field */}
                      <div className="space-y-2">
                        <Label htmlFor="password" className="flex items-center gap-2">
                          <Shield className="h-4 w-4" />
                          Password *
                        </Label>
                        <div className="relative">
                          <Input
                            id="password"
                            name="password"
                            type={showPassword ? "text" : "password"}
                            value={formData.password}
                            onChange={handleInputChange}
                            placeholder="Enter secure password"
                            className={errors.password ? "border-red-500 pr-10" : "pr-10"}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                            onClick={togglePasswordVisibility}
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4 text-gray-400" />
                            ) : (
                              <Eye className="h-4 w-4 text-gray-400" />
                            )}
                          </Button>
                        </div>
                        
                        {/* Password Strength Indicator */}
                        {passwordStrength > 0 && (
                          <div className="mt-2">
                            <div className="flex items-center gap-2 mb-1">
                              <div className="flex-1">
                                <Progress 
                                  value={passwordStrength} 
                                  className={`h-2 ${getPasswordStrengthColor()}`} 
                                />
                              </div>
                              <span className="text-xs text-muted-foreground min-w-[60px]">
                                {passwordStrength < 30 ? "Weak" : passwordStrength < 70 ? "Medium" : "Strong"}
                              </span>
                            </div>
                            {passwordStrength < 70 && (
                              <p className="text-xs text-amber-600 flex items-center gap-1">
                                <AlertCircle className="h-3 w-3" />
                                Add uppercase letters and numbers for a stronger password
                              </p>
                            )}
                          </div>
                        )}
                        
                        {errors.password && (
                          <p className="text-red-500 text-sm flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" />
                            {errors.password}
                          </p>
                        )}
                      </div>
                    </div>
                  </form>
                ) : (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.4 }}
                    className="space-y-6"
                  >
                    <div className="text-center mb-6">
                      <CheckCircle className="mx-auto h-12 w-12 text-green-500 mb-4" />
                      <h2 className="text-2xl font-bold">Ready to Create</h2>
                      <p className="text-muted-foreground">Please review the administrator details before continuing</p>
                    </div>
                    
                    <Card className="bg-muted/30">
                      <CardHeader>
                        <CardTitle className="text-lg flex items-center gap-2">
                          <Shield className="h-5 w-5" />
                          Global Administrator Details
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <div className="text-sm text-muted-foreground">Full Name</div>
                            <div className="font-medium text-lg">{formData.name}</div>
                          </div>
                          
                          <div>
                            <div className="text-sm text-muted-foreground">Email Address</div>
                            <div className="font-medium">{formData.email}</div>
                          </div>
                          
                          <div>
                            <div className="text-sm text-muted-foreground">Role</div>
                            <Badge variant="default" className="font-medium">
                              Global Administrator
                            </Badge>
                          </div>
                          
                          <div>
                            <div className="text-sm text-muted-foreground">Password</div>
                            <div className="font-medium text-green-600 flex items-center gap-2">
                              <CheckCircle className="h-4 w-4" />
                              Secure password set
                            </div>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                )}
              </CardContent>
              
              <CardFooter className="flex justify-between border-t p-6">
                <Button 
                  type="button" 
                  variant="outline" 
                  onClick={() => {
                    if (showPreview) {
                      setShowPreview(false);
                    } else {
                      router.push("/dashboard/global/user");
                    }
                  }}
                >
                  {showPreview ? "Back to Form" : "Cancel"}
                </Button>
                
                {!showPreview ? (
                  <Button
                    type="submit"
                    form="userForm"
                    disabled={!formData.name || !formData.email || !formData.password}
                    className="flex items-center gap-2"
                  >
                    <CheckCircle className="h-4 w-4" />
                    Review Details
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => createMutation.mutate(formData)}
                    disabled={createMutation.isPending}
                    className="flex gap-2 items-center"
                  >
                    {createMutation.isPending ? (
                      <>
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        Creating Administrator...
                      </>
                    ) : (
                      <>
                        <Shield className="h-4 w-4" />
                        Create Administrator
                      </>
                    )}
                  </Button>
                )}
              </CardFooter>
            </Card>
          </div>
        </motion.div>
      </div>
    </>
  );
}
