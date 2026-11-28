'use strict';
require('dotenv').config();
const fs=require('fs'),path=require('path'),sqlite3=require('sqlite3').verbose();
const source=path.resolve(process.env.DB_FILE||path.join(__dirname,'..','data','nouh-tech.sqlite'));
const dir=path.resolve(process.env.BACKUP_DIR||path.join(__dirname,'..','backups'));
fs.mkdirSync(dir,{recursive:true}); if(!fs.existsSync(source))throw new Error(`Base introuvable : ${source}`);
const stamp=new Date().toISOString().replace(/[:.]/g,'-'),target=path.join(dir,`nouh-tech-${stamp}.sqlite`),db=new sqlite3.Database(source);
db.run(`VACUUM INTO ?`,[target],err=>{db.close();if(err){console.error(err.message);process.exit(1)}console.log(`Sauvegarde cohérente créée : ${target}`);});
