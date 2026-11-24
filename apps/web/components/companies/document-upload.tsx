import { ChangeEvent, useState } from 'react';
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Progress } from "../ui/progress";
import { FileIcon, UploadCloud } from "lucide-react";
import { motion } from "framer-motion";
import Image from 'next/image';

interface DocumentUploadProps {
  documentIndex: number;
  documentName: string;
  documentType: string;
  file: File | null;
  filePreview: string | null;
  uploadingFile: string | null;
  uploadProgress: number;
  isRequired?: boolean;
  description?: string;
  colorTheme?: 'blue' | 'amber' | 'purple' | 'green';
  onFileChange: (e: ChangeEvent<HTMLInputElement>, fieldName: string, index: number) => void;
  onRemoveFile: (index: number) => void;
  errorMessage?: string;
}

export function DocumentUpload({
  documentIndex,
  documentName,
  documentType,
  file,
  filePreview,
  uploadingFile,
  uploadProgress,
  isRequired = true,
  description,
  colorTheme = 'blue',
  onFileChange,
  onRemoveFile,
  errorMessage
}: DocumentUploadProps) {
  const fieldName = `document_${documentIndex}`;
  
  // Theme colors
  const themeColors = {
    blue: {
      bg: 'from-blue-50 via-white to-blue-50',
      border: 'hover:border-blue-400',
      badge: 'text-blue-700',
      heading: 'text-blue-700',
      uploadBg: 'bg-blue-50 hover:bg-blue-100',
      uploadBorder: 'border-blue-300',
      uploadText: 'text-blue-700',
      uploadIcon: 'text-blue-500',
      uploadingBg: 'bg-blue-100',
      progressBg: 'bg-blue-200',
      progressIndicator: 'bg-blue-600',
      progressText: 'text-blue-800',
      description: 'text-blue-700'
    },
    amber: {
      bg: 'from-amber-50 via-white to-amber-50',
      border: 'hover:border-amber-400',
      badge: 'text-amber-700',
      heading: 'text-amber-700',
      uploadBg: 'bg-amber-50 hover:bg-amber-100',
      uploadBorder: 'border-amber-300',
      uploadText: 'text-amber-700',
      uploadIcon: 'text-amber-500',
      uploadingBg: 'bg-amber-100',
      progressBg: 'bg-amber-200',
      progressIndicator: 'bg-amber-600',
      progressText: 'text-amber-800',
      description: 'text-amber-700'
    },
    purple: {
      bg: 'from-purple-50 via-white to-purple-50',
      border: 'hover:border-purple-400',
      badge: 'text-purple-700',
      heading: 'text-purple-700',
      uploadBg: 'bg-purple-50 hover:bg-purple-100',
      uploadBorder: 'border-purple-300',
      uploadText: 'text-purple-700',
      uploadIcon: 'text-purple-500',
      uploadingBg: 'bg-purple-100',
      progressBg: 'bg-purple-200',
      progressIndicator: 'bg-purple-600',
      progressText: 'text-purple-800',
      description: 'text-purple-700'
    },
    green: {
      bg: 'from-green-50 via-white to-green-50',
      border: 'hover:border-green-400',
      badge: 'text-green-700',
      heading: 'text-green-700',
      uploadBg: 'bg-green-50 hover:bg-green-100',
      uploadBorder: 'border-green-300',
      uploadText: 'text-green-700',
      uploadIcon: 'text-green-500',
      uploadingBg: 'bg-green-100',
      progressBg: 'bg-green-200',
      progressIndicator: 'bg-green-600',
      progressText: 'text-green-800',
      description: 'text-green-700'
    }
  };
  
  const colors = themeColors[colorTheme];

  return (
    <motion.div 
      whileHover={{ y: -4 }}
      transition={{ type: "spring", stiffness: 300 }}
      className={`space-y-3 p-5 border rounded-xl shadow-xl bg-gradient-to-br ${colors.bg} ${colors.border} transition-colors`}
    >
      <div className="flex items-center justify-between">
        <h3 className={`font-semibold ${colors.heading}`}>{documentName}</h3>
        <Badge 
          variant={uploadingFile === fieldName ? "secondary" : "outline"} 
          className={uploadingFile === fieldName ? 'animate-pulse' : ''}
        >
          {uploadingFile === fieldName ? 'Uploading...' : isRequired ? 'Required' : 'Optional'}
        </Badge>
      </div>
      
      <div>
        {filePreview ? (
          <div className="relative group">
            <div className="relative border rounded-lg p-3 bg-white overflow-hidden">
              {filePreview.startsWith('blob:') && file?.type.startsWith('image/') ? (
                <div className="relative w-full h-32">
                  <Image
                    src={filePreview}
                    alt={`${documentName} preview`}
                    layout="fill"
                    objectFit="contain"
                    className="rounded-md"
                  />
                </div>
              ) : (
                <div className="w-full h-32 flex items-center justify-center bg-slate-100 rounded-md">
                  <div className="flex flex-col items-center p-4">
                    <FileIcon className={`h-10 w-10 ${colors.uploadIcon}`} />
                    <span className="mt-2 text-sm text-slate-600">
                      {file?.type?.split('/')[1]?.toUpperCase() || 'Document'}
                    </span>
                  </div>
                </div>
              )}
              
              <p className="text-sm text-gray-800 font-medium break-all">{file?.name}</p>
              <p className="text-xs text-gray-500">
                {file?.size ? `${(file.size / 1024).toFixed(1)} KB` : ''}
              </p>
            </div>
            
            <div className="absolute inset-0 bg-black bg-opacity-40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-lg">
              <Button 
                variant="destructive"
                size="sm"
                className="text-xs"
                onClick={() => onRemoveFile(documentIndex)}
              >
                Replace File
              </Button>
            </div>
          </div>
        ) : (
          <>
            <Label
              htmlFor={fieldName}
              className={`relative flex flex-col items-center justify-center w-full h-32 border-2 border-dashed ${colors.uploadBorder} rounded-lg cursor-pointer ${colors.uploadBg} transition-colors`}
            >
              <div className="flex flex-col items-center justify-center pt-5 pb-6">
                <UploadCloud className={`w-10 h-10 ${colors.uploadIcon} mb-3`} />
                <p className={`mb-2 text-sm ${colors.uploadText}`}>
                  <span className="font-semibold">Click to upload</span> or drag and drop
                </p>
                <p className={`text-xs ${colors.uploadText}`}>PDF or images (MAX. 10MB)</p>
              </div>
              
              {uploadingFile === fieldName && (
                <div className={`absolute inset-0 flex items-center justify-center ${colors.uploadingBg} bg-opacity-75 rounded-lg`}>
                  <div className="w-full max-w-[80%]">
                    <Progress 
                      value={uploadProgress} 
                      className={`h-2 ${colors.progressBg}`}
                      // Custom styles applied with CSS
                      style={{
                        "--progress-indicator-color": colors.progressIndicator
                      } as React.CSSProperties}
                    />
                    <p className={`text-xs text-center mt-2 ${colors.progressText} font-medium`}>
                      {uploadProgress}%
                    </p>
                  </div>
                </div>
              )}
            </Label>
            <Input 
              id={fieldName} 
              type="file" 
              className="hidden" 
              onChange={(e: ChangeEvent<HTMLInputElement>) => onFileChange(e, fieldName, documentIndex)}
              accept=".pdf,.jpg,.jpeg,.png,.gif" 
            />
          </>
        )}
        
        {errorMessage && (
          <p className="text-red-500 text-xs mt-1">{errorMessage}</p>
        )}
      </div>
      
      {description && (
        <div className={`text-xs ${colors.description}`}>
          <p>{description}</p>
        </div>
      )}
    </motion.div>
  );
}