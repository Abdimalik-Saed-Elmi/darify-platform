import { Router } from "express";
import { queryAdminChat } from "@/controller/admin/chat/Chat.Controller";

const chatRoutes = Router();

chatRoutes.post("/query", queryAdminChat);

export default chatRoutes;
