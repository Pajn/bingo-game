use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

use spacetimedb::{Identity, ReducerContext, Table};

#[spacetimedb::table(name = "game", public, accessor = game)]
pub struct Game {
    #[primary_key]
    pub game_id: u64,
    pub creator_identity: Identity,
    pub name: String,
    pub board_size: u16,
}

#[spacetimedb::table(name = "cell_pool", public, accessor = cell_pool)]
pub struct CellPool {
    #[primary_key]
    pub cell_id: u64,
    #[index(btree)]
    pub game_id: u64,
    pub content: String,
}

#[spacetimedb::table(name = "player", public, accessor = player)]
pub struct Player {
    #[primary_key]
    #[auto_inc]
    pub player_id: u64,
    #[index(btree)]
    pub identity: Identity,
    #[index(btree)]
    pub game_id: u64,
    pub name: String,
    pub is_active: bool,
}

#[spacetimedb::table(name = "player_cell", public, accessor = player_cell)]
pub struct PlayerCell {
    #[primary_key]
    #[auto_inc]
    pub player_cell_id: u64,
    #[index(btree)]
    pub player_identity: Identity,
    #[index(btree)]
    pub game_id: u64,
    #[index(btree)]
    pub cell_id: u64,
    pub slot_index: u16,
    pub is_checked: bool,
}

#[spacetimedb::table(name = "game_admin", public, accessor = game_admin)]
pub struct GameAdmin {
    #[primary_key]
    #[auto_inc]
    pub game_admin_id: u64,
    #[index(btree)]
    pub game_id: u64,
    #[index(btree)]
    pub identity: Identity,
}

fn next_cell_id(ctx: &ReducerContext) -> u64 {
    ctx.db
        .cell_pool()
        .iter()
        .map(|c| c.cell_id)
        .max()
        .unwrap_or(0)
        .saturating_add(1)
}

fn required_cells(board_size: u16) -> Result<usize, String> {
    if board_size == 0 {
        return Err("board_size must be greater than zero".to_string());
    }

    let n = board_size as usize;
    n.checked_mul(n)
        .ok_or_else(|| "board_size is too large".to_string())
}

fn hash_pair<T: Hash, U: Hash>(a: &T, b: &U) -> u64 {
    let mut hasher = DefaultHasher::new();
    a.hash(&mut hasher);
    b.hash(&mut hasher);
    hasher.finish()
}

fn is_admin(ctx: &ReducerContext, game_id: u64, identity: Identity) -> bool {
    if let Some(game) = ctx.db.game().game_id().find(&game_id) {
        if game.creator_identity == identity {
            return true;
        }
    }

    ctx.db
        .game_admin()
        .game_id()
        .filter(&game_id)
        .any(|admin| admin.identity == identity)
}

fn require_admin(ctx: &ReducerContext, game_id: u64) -> Result<(), String> {
    if !is_admin(ctx, game_id, ctx.sender()) {
        return Err("only admins can perform this action".to_string());
    }
    Ok(())
}

#[spacetimedb::reducer]
pub fn create_game(
    ctx: &ReducerContext,
    game_id: u64,
    name: String,
    board_size: u16,
    initial_cells: Vec<String>,
) -> Result<(), String> {
    let trimmed_name = name.trim();
    if trimmed_name.is_empty() {
        return Err("game name cannot be empty".to_string());
    }

    let needed = required_cells(board_size)?;
    let valid_cells = initial_cells
        .iter()
        .filter(|cell| !cell.trim().is_empty())
        .count();
    if valid_cells < needed {
        return Err(format!(
            "not enough initial cells: need at least {}, got {}",
            needed, valid_cells
        ));
    }

    if ctx.db.game().game_id().find(&game_id).is_some() {
        return Err("game_id already exists".to_string());
    }

    ctx.db.game().insert(Game {
        game_id,
        creator_identity: ctx.sender(),
        name: trimmed_name.to_string(),
        board_size,
    });

    let mut cell_id = next_cell_id(ctx);
    for content in initial_cells {
        let trimmed = content.trim();
        if trimmed.is_empty() {
            continue;
        }

        ctx.db.cell_pool().insert(CellPool {
            cell_id,
            game_id,
            content: trimmed.to_string(),
        });
        cell_id = cell_id.saturating_add(1);
    }

    Ok(())
}

#[spacetimedb::reducer]
pub fn join_game(ctx: &ReducerContext, game_id: u64, name: String) -> Result<(), String> {
    let game = ctx
        .db
        .game()
        .game_id()
        .find(&game_id)
        .ok_or_else(|| "game not found".to_string())?;

    let player_name = name.trim();
    if player_name.is_empty() {
        return Err("name cannot be empty".to_string());
    }

    let sender = ctx.sender();

    if let Some(existing) = ctx
        .db
        .player()
        .identity()
        .filter(&sender)
        .find(|p| p.game_id == game_id)
    {
        if existing.is_active {
            return Err("player is already active in this game".to_string());
        }

        let board_exists = ctx
            .db
            .player_cell()
            .player_identity()
            .filter(&sender)
            .any(|pc| pc.game_id == game_id);
        if !board_exists {
            return Err("player has no existing board in this game".to_string());
        }

        ctx.db.player().player_id().update(Player {
            player_id: existing.player_id,
            identity: existing.identity,
            game_id: existing.game_id,
            name: player_name.to_string(),
            is_active: true,
        });
        return Ok(());
    }

    let needed = required_cells(game.board_size)?;
    let pool: Vec<CellPool> = ctx
        .db
        .cell_pool()
        .game_id()
        .filter(&game_id)
        .collect();

    if pool.len() < needed {
        return Err(format!(
            "cell pool too small for board: need {}, have {}",
            needed,
            pool.len()
        ));
    }

    // Deterministic pseudo-random selection by hashing player identity with cell_id.
    let mut ranked: Vec<(u64, CellPool)> = pool
        .into_iter()
        .map(|cell| (hash_pair(&sender, &cell.cell_id), cell))
        .collect();
    ranked.sort_by_key(|(score, _)| *score);

    ctx.db.player().insert(Player {
        player_id: 0,
        identity: sender,
        game_id,
        name: player_name.to_string(),
        is_active: true,
    });

    for (slot, (_, cell)) in ranked.into_iter().take(needed).enumerate() {
        ctx.db.player_cell().insert(PlayerCell {
            player_cell_id: 0,
            player_identity: sender,
            game_id,
            cell_id: cell.cell_id,
            slot_index: slot as u16,
            is_checked: false,
        });
    }

    Ok(())
}

#[spacetimedb::reducer]
pub fn update_game_name(ctx: &ReducerContext, game_id: u64, name: String) -> Result<(), String> {
    require_admin(ctx, game_id)?;

    let game = ctx
        .db
        .game()
        .game_id()
        .find(&game_id)
        .ok_or_else(|| "game not found".to_string())?;

    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("game name cannot be empty".to_string());
    }

    ctx.db.game().game_id().update(Game {
        game_id: game.game_id,
        creator_identity: game.creator_identity,
        name: trimmed.to_string(),
        board_size: game.board_size,
    });

    Ok(())
}

#[spacetimedb::reducer]
pub fn set_player_admin(
    ctx: &ReducerContext,
    game_id: u64,
    player_id: u64,
    is_admin_flag: bool,
) -> Result<(), String> {
    require_admin(ctx, game_id)?;

    let player = ctx
        .db
        .player()
        .player_id()
        .find(&player_id)
        .ok_or_else(|| "player not found".to_string())?;

    if player.game_id != game_id {
        return Err("player does not belong to this game".to_string());
    }

    let target_identity = player.identity;

    if let Some(existing) = ctx
        .db
        .game_admin()
        .game_id()
        .filter(&game_id)
        .find(|a| a.identity == target_identity)
    {
        if !is_admin_flag {
            ctx.db.game_admin().game_admin_id().delete(&existing.game_admin_id);
        }
        return Ok(());
    }

    if is_admin_flag {
        ctx.db.game_admin().insert(GameAdmin {
            game_admin_id: 0,
            game_id,
            identity: target_identity,
        });
    }

    Ok(())
}

#[spacetimedb::reducer]
pub fn edit_cell(
    ctx: &ReducerContext,
    game_id: u64,
    cell_id: u64,
    content: String,
) -> Result<(), String> {
    require_admin(ctx, game_id)?;

    let current = ctx
        .db
        .cell_pool()
        .cell_id()
        .find(&cell_id)
        .ok_or_else(|| "cell not found".to_string())?;

    if current.game_id != game_id {
        return Err("cell does not belong to this game".to_string());
    }

    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err("cell content cannot be empty".to_string());
    }

    ctx.db.cell_pool().cell_id().update(CellPool {
        cell_id: current.cell_id,
        game_id: current.game_id,
        content: trimmed.to_string(),
    });
    Ok(())
}

#[spacetimedb::reducer]
pub fn add_cell(ctx: &ReducerContext, game_id: u64, content: String) -> Result<(), String> {
    require_admin(ctx, game_id)?;

    if ctx.db.game().game_id().find(&game_id).is_none() {
        return Err("game not found".to_string());
    }

    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err("cell content cannot be empty".to_string());
    }

    let cell_id = next_cell_id(ctx);
    ctx.db.cell_pool().insert(CellPool {
        cell_id,
        game_id,
        content: trimmed.to_string(),
    });
    Ok(())
}

#[spacetimedb::reducer]
pub fn delete_cell(ctx: &ReducerContext, game_id: u64, cell_id: u64) -> Result<(), String> {
    require_admin(ctx, game_id)?;

    let existing = ctx
        .db
        .cell_pool()
        .cell_id()
        .find(&cell_id)
        .ok_or_else(|| "cell not found".to_string())?;

    if existing.game_id != game_id {
        return Err("cell does not belong to this game".to_string());
    }

    let is_in_use = ctx
        .db
        .player_cell()
        .cell_id()
        .filter(&cell_id)
        .next()
        .is_some();
    if is_in_use {
        return Err("cannot delete cell while referenced by a player board".to_string());
    }

    ctx.db.cell_pool().cell_id().delete(&cell_id);
    Ok(())
}

#[spacetimedb::reducer]
pub fn toggle_check(ctx: &ReducerContext, cell_id: u64) -> Result<(), String> {
    let sender = ctx.sender();

    let cell = ctx
        .db
        .cell_pool()
        .cell_id()
        .find(&cell_id)
        .ok_or_else(|| "cell not found".to_string())?;

    let membership = ctx
        .db
        .player()
        .identity()
        .filter(&sender)
        .find(|p| p.game_id == cell.game_id)
        .ok_or_else(|| "player membership not found for this game".to_string())?;

    if !membership.is_active {
        return Err("inactive players cannot toggle cells".to_string());
    }

    let row = ctx
        .db
        .player_cell()
        .player_identity()
        .filter(&sender)
        .find(|pc| pc.game_id == cell.game_id && pc.cell_id == cell_id)
        .ok_or_else(|| "cell is not on this player's board".to_string())?;

    ctx.db.player_cell().player_cell_id().update(PlayerCell {
        player_cell_id: row.player_cell_id,
        player_identity: row.player_identity,
        game_id: row.game_id,
        cell_id: row.cell_id,
        slot_index: row.slot_index,
        is_checked: !row.is_checked,
    });

    Ok(())
}

#[spacetimedb::reducer]
pub fn leave_game(ctx: &ReducerContext, game_id: u64) -> Result<(), String> {
    let sender = ctx.sender();

    let player = ctx
        .db
        .player()
        .identity()
        .filter(&sender)
        .find(|p| p.game_id == game_id)
        .ok_or_else(|| "player not found in this game".to_string())?;

    if !player.is_active {
        return Ok(());
    }

    ctx.db.player().player_id().update(Player {
        player_id: player.player_id,
        identity: player.identity,
        game_id: player.game_id,
        name: player.name,
        is_active: false,
    });
    Ok(())
}
