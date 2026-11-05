"use client";

import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  getMessages,
  getMessageThread,
  sendMessage,
  replyToMessage,
  markAsRead,
  MessageThread,
  Message,
  SendMessageRequest,
} from "@/lib/api/notifications";
import { format } from "date-fns";
import {
  Mail,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  AlertCircle,
  Bell,
  MessageSquare,
  ArrowLeft,
  Send,
  Loader2,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "react-hot-toast";
import Link from "next/link";
import { Skeleton } from "@/components/ui/skeleton";

export default function MessagesPage() {
  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [selectedThread, setSelectedThread] = useState<MessageThread | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [loadingThread, setLoadingThread] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [readFilter, setReadFilter] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [showCompose, setShowCompose] = useState(false);
  const [sendToAll, setSendToAll] = useState(false);
  const [composeData, setComposeData] = useState<SendMessageRequest>({
    recipientCompanyCode: "",
    subject: "",
    content: "",
    type: "NORMAL",
  });
  const [replyContent, setReplyContent] = useState("");

  const queryClient = useQueryClient();

  // React Query for fetching messages
  const { data: messagesData, isLoading: isLoadingMessagesQuery, refetch: refetchMessages } = useQuery({
    queryKey: ["messages", "global", typeFilter, readFilter, pagination.page, pagination.limit],
    queryFn: async () => {
      const response = await getMessages(
        {
          type: typeFilter !== "all" ? typeFilter : undefined,
          read: readFilter !== "all" ? readFilter : undefined,
          page: pagination.page,
          limit: pagination.limit,
        },
        "global"
      );
      if (response.success && response.data) {
        if (response.pagination) {
          setPagination(prev => ({
            ...prev,
            total: response.pagination!.totalItems,
            totalPages: response.pagination!.totalPages,
          }));
        }
        return response.data;
      }
      return [];
    },
    refetchInterval: 30000, // Poll every 30 seconds
  });

  // React Query mutation for sending message
  const sendMessageMutation = useMutation({
    mutationFn: async (data: SendMessageRequest) => {
      const response = await sendMessage(data, "global");
      if (!response.success) {
        const errorMessage =
          response.status === 404
            ? "Company code not found. Please check the code and try again."
            : response.error || "Failed to send message";
        throw new Error(errorMessage);
      }
      return response.data;
    },
    onSuccess: (_, variables) => {
      const successMessage =
        variables.sendToAll && variables.recipientCompanyType
          ? `Message sent to all ${variables.recipientCompanyType} companies`
          : "Message sent successfully";
      toast.success(successMessage);
      setShowCompose(false);
      setSendToAll(false);
      setComposeData({
        recipientCompanyCode: "",
        subject: "",
        content: "",
        type: "NORMAL",
      });
      queryClient.invalidateQueries({ queryKey: ["messages", "global"] });
      refetchMessages();
    },
    onError: (error: any) => {
      toast.error(error?.message || "Failed to send message");
    },
  });

  // React Query mutation for replying to message
  const replyMutation = useMutation({
    mutationFn: async ({ threadId, content }: { threadId: string; content: string }) => {
      const response = await replyToMessage(threadId, { content }, "global");
      if (!response.success) {
        throw new Error(response.error || "Failed to send reply");
      }
      return response.data;
    },
    onSuccess: (_, variables) => {
      toast.success("Reply sent successfully");
      setReplyContent("");
      // Refetch the thread to get updated messages
      if (selectedThread && selectedThread.id === variables.threadId) {
        fetchThreadDetails(variables.threadId);
      }
      queryClient.invalidateQueries({ queryKey: ["messages", "global"] });
      refetchMessages();
    },
    onError: (error: any) => {
      toast.error(error?.message || "Failed to send reply");
    },
  });

  useEffect(() => {
    if (messagesData) {
      setThreads(messagesData);
    }
  }, [messagesData]);

  // Update loading state based on React Query
  useEffect(() => {
    setLoading(isLoadingMessagesQuery);
  }, [isLoadingMessagesQuery]);

  // Fetch thread details
  const fetchThreadDetails = async (threadId: string) => {
    if (loadingThread === threadId) return;
    
    const threadFromList = threads.find(t => t.id === threadId);
    if (threadFromList) {
      setSelectedThread({
        ...threadFromList,
        messages: undefined,
      } as MessageThread);
    }
    
    try {
      setLoadingThread(threadId);
      const response = await getMessageThread(threadId, "global");
      if (response.success && response.data) {
        setSelectedThread(response.data);
        if (!response.data.isRead) {
          await markAsRead(threadId, "global");
          refetchMessages();
        }
      } else {
        toast.error(response.error || "Failed to load thread");
        setSelectedThread(null);
      }
    } catch (error) {
      console.error("Error fetching thread:", error);
      toast.error("Failed to load thread");
      setSelectedThread(null);
    } finally {
      setLoadingThread(null);
    }
  };

  // Handle send message
  const handleSendMessage = async () => {
    if (!composeData.subject || !composeData.content) {
      toast.error("Please fill in subject and content");
      return;
    }

    if (!sendToAll && !composeData.recipientCompanyCode) {
      toast.error("Please enter recipient company code or select 'Send to All'");
      return;
    }

    if (sendToAll && !composeData.recipientCompanyType) {
      toast.error("Please select company type for broadcast");
      return;
    }

    const messageData: SendMessageRequest = {
      ...composeData,
      sendToAll: sendToAll,
      recipientCompanyCode: sendToAll ? undefined : composeData.recipientCompanyCode,
    };
    
    sendMessageMutation.mutate(messageData);
  };

  // Handle reply
  const handleReply = async () => {
    if (!replyContent.trim() || !selectedThread) {
      toast.error("Please enter a reply");
      return;
    }

    replyMutation.mutate({ threadId: selectedThread.id, content: replyContent });
  };


  const getTypeBadge = (type: string) => {
    const variants = {
      NORMAL: { variant: "default" as const, icon: MessageSquare },
      REMINDER: { variant: "secondary" as const, icon: Bell },
      ALERT: { variant: "destructive" as const, icon: AlertCircle },
    };
    const config = variants[type as keyof typeof variants] || variants.NORMAL;
    const Icon = config.icon;
    return (
      <Badge variant={config.variant} className="gap-1">
        <Icon className="h-3 w-3" />
        {type}
      </Badge>
    );
  };

  const filteredThreads = threads.filter((thread) => {
    if (searchTerm) {
      const searchLower = searchTerm.toLowerCase();
      return (
        thread.subject.toLowerCase().includes(searchLower) ||
        thread.senderCompany.name.toLowerCase().includes(searchLower)
      );
    }
    return true;
  });

  if (selectedThread) {
    const isLoadingMessages = loadingThread === selectedThread.id || !selectedThread.messages;
    
    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center gap-4 pb-4 border-b">
          <Button
            variant="ghost"
            size="icon"
            className="hover:bg-muted"
            onClick={() => {
              setSelectedThread(null);
              setLoadingThread(null);
            }}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex-1">
            <h1 className="text-3xl font-bold tracking-tight">{selectedThread.subject}</h1>
            <div className="flex items-center gap-3 mt-2">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Mail className="h-4 w-4" />
                <span className="font-medium">
                  {selectedThread.isSent ? (
                    selectedThread.isBroadcast && (selectedThread as any).broadcastRecipientType ? (
                      <>To: ALL {(selectedThread as any).broadcastRecipientType === "AGENCY" ? "AGENCIES" : (selectedThread as any).broadcastRecipientType === "AIRLINE" ? "AIRLINES" : (selectedThread as any).broadcastRecipientType === "SATTA" ? "SATTA" : (selectedThread as any).broadcastRecipientType}</>
                    ) : (
                      <>To: {selectedThread.recipientCompany?.name || "Unknown"}</>
                    )
                  ) : (
                    <>From: {selectedThread.senderCompany.name}</>
                  )}
                </span>
              </div>
              {getTypeBadge(selectedThread.type)}
              <span className="text-xs text-muted-foreground">
                {format(new Date(selectedThread.createdAt), "PPp")}
              </span>
            </div>
          </div>
        </div>

        {/* Messages Container */}
        <Card className="shadow-lg border-0 bg-gradient-to-br from-background to-muted/20">
          <CardContent className="p-6 space-y-6">
            {isLoadingMessages ? (
              <>
                {[1, 2, 3].map((i) => (
                  <div key={i} className={`pb-6 ${i < 3 ? "border-b border-border/50" : ""}`}>
                    <div className="flex items-start gap-4 mb-3">
                      <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
                        <Skeleton className="h-8 w-8 rounded-full" />
                      </div>
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-2">
                          <Skeleton className="h-5 w-32" />
                          <Skeleton className="h-4 w-24" />
                        </div>
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-3/4" />
                      </div>
                    </div>
                  </div>
                ))}
              </>
            ) : (
              selectedThread.messages?.map((message, index) => (
                <div
                  key={message.id}
                  className={`flex gap-4 ${index < selectedThread.messages!.length - 1 ? "pb-6 border-b border-border/50" : ""}`}
                >
                  {/* Avatar */}
                  <div className="flex-shrink-0">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary/20 to-primary/10 flex items-center justify-center border-2 border-primary/20">
                      <span className="text-sm font-semibold text-primary">
                        {message.senderUser.name.charAt(0).toUpperCase()}
                      </span>
                    </div>
                  </div>
                  
                  {/* Message Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-2">
                      <p className="font-semibold text-foreground">{message.senderUser.name}</p>
                      <span className="text-xs text-muted-foreground">
                        {format(new Date(message.createdAt), "PPp")}
                      </span>
                    </div>
                    <div className="bg-muted/50 rounded-lg p-4 border border-border/50 shadow-sm">
                      <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                        {message.content}
                      </p>
                    </div>
                  </div>
                </div>
              ))
            )}

            {/* Reply Section */}
            {!isLoadingMessages && selectedThread.canReply !== false && (
              <div className="pt-6 border-t border-border/50 mt-6">
                <Label htmlFor="reply" className="text-base font-semibold mb-3 block">
                  Reply
                </Label>
                <div className="space-y-3">
                  <Textarea
                    id="reply"
                    placeholder="Type your reply..."
                    value={replyContent}
                    onChange={(e) => setReplyContent(e.target.value)}
                    className="min-h-[120px] resize-none border-2 focus:border-primary/50"
                  />
                  <div className="flex justify-end">
                    <Button
                      onClick={handleReply}
                      disabled={replyMutation.isPending || !replyContent.trim()}
                      className="min-w-[120px] shadow-md hover:shadow-lg transition-shadow"
                      size="lg"
                    >
                      {replyMutation.isPending ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Sending...
                        </>
                      ) : (
                        <>
                          <Send className="mr-2 h-4 w-4" />
                          Send Reply
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            )}
            {!isLoadingMessages && selectedThread.canReply === false && (
              <div className="pt-6 border-t border-border/50 mt-6">
                <div className="bg-muted/50 rounded-lg p-4 border border-border/50">
                  <p className="text-sm text-muted-foreground italic flex items-center gap-2">
                    <AlertCircle className="h-4 w-4" />
                    Replies are not allowed for this message
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Messages</h1>
          <p className="text-muted-foreground">
            Manage your notifications and messages
          </p>
        </div>
        <Dialog open={showCompose} onOpenChange={setShowCompose}>
          <DialogTrigger asChild>
            <Button className="shadow-md hover:shadow-lg transition-shadow" size="lg">
              <Plus className="mr-2 h-4 w-4" />
              Compose
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Compose Message</DialogTitle>
              <DialogDescription>
                Send a message to another company
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="sendToAll"
                  checked={sendToAll}
                  onCheckedChange={(checked) => {
                    setSendToAll(checked as boolean);
                    if (checked) {
                      setComposeData({ ...composeData, recipientCompanyCode: "" });
                    }
                  }}
                />
                <Label htmlFor="sendToAll" className="cursor-pointer">
                  Send to All Companies
                </Label>
              </div>
              {!sendToAll ? (
                <div className="space-y-2">
                  <Label htmlFor="recipient">Recipient Company Code</Label>
                  <Input
                    id="recipient"
                    placeholder="Enter company code (e.g., TRANCY44)"
                    value={composeData.recipientCompanyCode || ""}
                    onChange={(e) =>
                      setComposeData({
                        ...composeData,
                        recipientCompanyCode: e.target.value.toUpperCase(),
                      })
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    Enter the company code (e.g., TRANCY44) instead of company ID
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="companyType">Company Type</Label>
                  <Select
                    value={composeData.recipientCompanyType}
                    onValueChange={(value: "AIRLINE" | "AGENCY" | "SATTA") =>
                      setComposeData({ ...composeData, recipientCompanyType: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select company type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AIRLINE">Airlines</SelectItem>
                      <SelectItem value="AGENCY">Agencies</SelectItem>
                      <SelectItem value="SATTA">SATTA</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Message will be sent to all active companies of this type
                  </p>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="type">Notification Type</Label>
                <Select
                  value={composeData.type}
                  onValueChange={(value: "NORMAL" | "REMINDER" | "ALERT") =>
                    setComposeData({ ...composeData, type: value })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NORMAL">Normal</SelectItem>
                    <SelectItem value="REMINDER">Reminder</SelectItem>
                    <SelectItem value="ALERT">Alert</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="subject">Subject</Label>
                <Input
                  id="subject"
                  placeholder="Enter subject"
                  value={composeData.subject}
                  onChange={(e) =>
                    setComposeData({ ...composeData, subject: e.target.value })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="content">Message</Label>
                <Textarea
                  id="content"
                  placeholder="Enter your message..."
                  value={composeData.content}
                  onChange={(e) =>
                    setComposeData({ ...composeData, content: e.target.value })
                  }
                  className="min-h-[200px]"
                />
              </div>
              <Button
                onClick={handleSendMessage}
                disabled={sendMessageMutation.isPending}
                className="w-full"
              >
                {sendMessageMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Send className="mr-2 h-4 w-4" />
                    Send Message
                  </>
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <Card className="shadow-lg border-0">
        <CardHeader className="border-b">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pt-4">
            <div className="flex-1 w-full sm:w-auto flex items-center gap-2 bg-background rounded-lg px-3 py-2 border border-border/50">
              <Search className="h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search messages..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="border-0 focus-visible:ring-0 focus-visible:ring-offset-0 bg-transparent"
              />
            </div>
            <div className="flex gap-2 w-full sm:w-auto">
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="w-full sm:w-[150px] border-2">
                  <SelectValue placeholder="Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="NORMAL">Normal</SelectItem>
                  <SelectItem value="REMINDER">Reminder</SelectItem>
                  <SelectItem value="ALERT">Alert</SelectItem>
                </SelectContent>
              </Select>
              <Select value={readFilter} onValueChange={setReadFilter}>
                <SelectTrigger className="w-full sm:w-[150px] border-2">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="false">Unread</SelectItem>
                  <SelectItem value="true">Read</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-3 p-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="p-4 border-2 rounded-xl bg-muted/30">
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-10 w-10 rounded-full" />
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-2">
                          <Skeleton className="h-5 w-48" />
                          <Skeleton className="h-5 w-16" />
                          <Skeleton className="h-5 w-20" />
                        </div>
                        <Skeleton className="h-4 w-32" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-3/4" />
                        <Skeleton className="h-3 w-24" />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : filteredThreads.length === 0 ? (
            <div className="text-center py-16">
              <Mail className="h-16 w-16 mx-auto text-muted-foreground/50 mb-4" />
              <p className="text-lg font-medium text-muted-foreground">No messages found</p>
              <p className="text-sm text-muted-foreground mt-2">Try adjusting your filters</p>
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {filteredThreads.map((thread) => (
                <div
                  key={thread.id}
                  className={`p-5 cursor-pointer transition-all duration-200 hover:bg-gradient-to-r hover:from-primary/5 hover:to-primary/10 ${
                    !thread.isRead ? "bg-gradient-to-r from-blue-50/80 to-blue-50/40 border-l-4 border-l-blue-500" : "hover:border-l-4 hover:border-l-primary/50"
                  } ${loadingThread === thread.id ? "opacity-50 pointer-events-none" : ""}`}
                  onClick={() => fetchThreadDetails(thread.id)}
                >
                  <div className="flex items-start gap-4">
                    {/* Avatar */}
                    <div className="flex-shrink-0">
                      <div className={`w-12 h-12 rounded-full flex items-center justify-center border-2 ${
                        !thread.isRead 
                          ? "bg-gradient-to-br from-blue-500/20 to-blue-600/20 border-blue-500/30" 
                          : "bg-gradient-to-br from-muted to-muted/50 border-border/50"
                      }`}>
                        <Mail className={`h-5 w-5 ${!thread.isRead ? "text-blue-600" : "text-muted-foreground"}`} />
                      </div>
                    </div>
                    
                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      {loadingThread === thread.id && (
                        <div className="flex items-center gap-2 mb-3">
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                          <span className="text-sm text-muted-foreground">Loading...</span>
                        </div>
                      )}
                      <div className="flex items-start justify-between gap-3 mb-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <h3 className={`text-base font-semibold truncate ${
                              !thread.isRead ? "text-foreground font-bold" : "text-foreground"
                            }`}>
                              {thread.subject}
                            </h3>
                            {!thread.isRead && (
                              <Badge variant="default" className="h-5 px-2 bg-blue-600 hover:bg-blue-700">
                                New
                              </Badge>
                            )}
                            {getTypeBadge(thread.type)}
                          </div>
                          <p className="text-sm text-muted-foreground mb-1">
                            {thread.isSent ? (
                              thread.isBroadcast && (thread as any).broadcastRecipientType ? (
                                <span className="flex items-center gap-1">
                                  <span className="font-medium">To: ALL {(thread as any).broadcastRecipientType === "AGENCY" ? "AGENCIES" : (thread as any).broadcastRecipientType === "AIRLINE" ? "AIRLINES" : (thread as any).broadcastRecipientType === "SATTA" ? "SATTA" : (thread as any).broadcastRecipientType}</span>
                                </span>
                              ) : (
                                <span className="flex items-center gap-1">
                                  <span>To:</span>
                                  <span className="font-medium">{thread.recipientCompany?.name || "Unknown"}</span>
                                </span>
                              )
                            ) : (
                              <span className="flex items-center gap-1">
                                <span>From:</span>
                                <span className="font-medium">{thread.senderCompany.name}</span>
                              </span>
                            )}
                          </p>
                          {thread.latestMessage && (
                            <p className="text-sm text-muted-foreground line-clamp-2 mt-1">
                              {thread.latestMessage.content}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 mt-2">
                        <span className="text-xs text-muted-foreground">
                          {format(new Date(thread.updatedAt), "PPp")}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

