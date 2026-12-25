use super::*;
use rusqlite::params;

#[derive(Deserialize)]
pub(super) struct Capsule {
    id: Option<String>, rev: String, name: String, notes: String, tags: String, description: String,
}

pub(super) async fn save(State(app): State<Shared>, Path(id): Path<String>, Json(input): Json<Capsule>) -> Res {
    work(&app, move |a| {
        let repo = a.open_repo(&id)?;
        let ix = a.index(&id)?;
        let name = input.name.trim();
        if name.is_empty() || name.len()>160 || input.notes.len()>8000 || input.tags.len()>512 || input.description.len()>2048 {
            return Err(AppError::bad("Give this checkpoint a short name and shorten any long notes."));
        }
        let oid = gitops::resolve(&repo,&input.rev)?.id();
        let seq = ix.seq(oid)?;
        let db=a.db.get()?;
        let key=input.id.clone().unwrap_or_else(crate::registry::random_id);
        let mut meta = if input.id.is_some() {
            let raw:String=db.query_row("SELECT meta FROM capsules WHERE repo=? AND id=? AND oid=?",params![id,key,oid.to_string()],|r|r.get(0)).map_err(|_|AppError::missing("Checkpoint or commit no longer matches."))?;
            serde_json::from_str(&raw).map_err(AppError::internal)?
        } else {
            let mut c=commit_rows(a,&id,&ix,&[seq],false)?.remove(0);
            let refs=gitops::refs(&repo)?;
            let branches:Vec<_>=refs["refs"].as_array().into_iter().flatten().filter(|r|r["kind"]!="tag" && r["oid"].as_str().and_then(|s|Oid::from_str(s).ok()).and_then(|o|ix.by_oid.get(&o)).is_some_and(|&tip|ix.ancestors(tip)[seq as usize])).take(10).map(|r|r["name"].clone()).collect();
            c["branches"]=json!(branches);
            c
        };
        meta["name"]=json!(name);
        meta["id"]=json!(key);
        meta["notes"]=json!(input.notes);
        meta["description"]=json!(input.description);
        meta["tags"]=json!(input.tags);
        if input.id.is_some() {
            if db.execute("UPDATE capsules SET meta=? WHERE repo=? AND id=?",params![meta.to_string(),id,key])?!=1 {return Err(AppError::missing("This checkpoint was removed."));}
        } else if a.cfg.online {
            meta["available"]=json!(true);
        } else {
            db.execute("INSERT INTO capsules VALUES(?,?,?,?,?)",params![key,id,oid.to_string(),ix.commits[seq as usize].at,meta.to_string()])?;
        }
        Ok(Json(meta))
    }).await
}

pub(super) async fn list(State(app): State<Shared>, Path(id): Path<String>) -> Res {
    work(&app,move |a|{
        let repo=a.open_repo(&id)?;
        let ix=a.index(&id)?;
        let db=a.db.get()?;
        let mut st=db.prepare("SELECT oid,meta FROM capsules WHERE repo=? ORDER BY at,rowid")?;
        let mut rows=st.query([&id])?;
        let mut out=vec![];
        while let Some(r)=rows.next()? {
            let oid=Oid::from_str(&r.get::<_,String>(0)?)?;
            let mut meta:Value=serde_json::from_str(&r.get::<_,String>(1)?).map_err(AppError::internal)?;
            meta["available"]=json!(ix.by_oid.contains_key(&oid) && repo.find_commit(oid).and_then(|c|c.tree()).is_ok());
            out.push(meta);
        }
        Ok(Json(json!(out)))
    }).await
}
pub(super) async fn remove(State(app):State<Shared>,Path((id,key)):Path<(String,String)>)->Res{
    work(&app,move |a|{
        if a.db.get()?.execute("DELETE FROM capsules WHERE repo=? AND id=?",params![id,key])?!=1{return Err(AppError::missing("Checkpoint not found."));}
        Ok(Json(json!({"removed":true})))
    }).await
}
