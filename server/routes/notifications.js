'use strict';
const express=require('express');
const {requireAuth}=require('../middleware/auth');
const {all,run}=require('../db');
const router=express.Router();
router.use(requireAuth);
router.get('/',async(req,res)=>{
  const rows=await all("SELECT id,type,title,message,read_at AS readAt,created_at AS createdAt FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50",[req.user.id]);
  res.json(rows);
});
router.patch('/:id/read',async(req,res)=>{
  const id=Number(req.params.id); if(!Number.isInteger(id)) return res.status(400).json({error:'Notification invalide.'});
  const r=await run("UPDATE notifications SET read_at=datetime('now') WHERE id=? AND user_id=?",[id,req.user.id]);
  if(!r.changes)return res.status(404).json({error:'Notification introuvable.'});
  res.json({message:'Notification marquée comme lue.'});
});
router.post('/read-all',async(req,res)=>{await run("UPDATE notifications SET read_at=datetime('now') WHERE user_id=? AND read_at IS NULL",[req.user.id]);res.json({message:'Notifications marquées comme lues.'});});
module.exports=router;
