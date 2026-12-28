//! The bridge to the screens. The world stays in here; texts (JSON) go in and out through one shared buffer.
use crate::actions::{Action, apply};
use crate::drills::drill;
use crate::migrate;
use crate::newgame::{NewGame, new_game};
use crate::patch::Known;
use crate::queries::{ask, rule};
use crate::state::State;
use serde::Serialize;
use serde_json::ser::{Formatter, Serializer};
use std::cell::RefCell;
use std::io::{self, Write};

/// Numbers as JavaScript writes them: 5, not 5.0.
pub struct Plain;
impl Formatter for Plain {
    fn write_f64<W: ?Sized + Write>(&mut self, w: &mut W, x: f64) -> io::Result<()> {
        if x.fract() == 0.0 && x.abs() < 9e15 { write!(w, "{}", x as i64) } else { write!(w, "{x:?}") }
    }
}
pub fn write_json(out: &mut Vec<u8>, x: &(impl Serialize + ?Sized)) {
    x.serialize(&mut Serializer::with_formatter(out, Plain)).expect("plain data can always be written");
}

#[derive(Default)]
pub struct Bridge {
    pub world: Option<State>,
    /// The world as the screens last heard of it.
    known: Known,
}
thread_local! {
    static BRIDGE: RefCell<Bridge> = RefCell::default();
    static BUFFER: RefCell<Vec<u8>> = RefCell::default();
}

impl Bridge {
    /// Answers one request: what is asked, and with what. An error is a text for the player.
    pub fn answer(&mut self, name: &str, args: &str, out: &mut Vec<u8>) -> Result<(), String> {
        let wrong = |e: serde_json::Error| format!("Invalid request: {e}");
        match name {
            // A new world; the answer is all of it.
            "new" => {
                let mut s = new_game(serde_json::from_str::<NewGame>(args).map_err(wrong)?);
                write_json(out, &s);
                self.known = Known::of(&mut s);
                self.world = Some(s);
            }
            // A world from outside. The answer says whether it is one this engine can play.
            "open" => {
                let opened = migrate::open(args).map_err(wrong)?;
                write_json(out, &opened.is_some());
                if let Some(mut s) = opened {
                    self.known = Known::of(&mut s);
                    self.world = Some(s);
                }
            }
            _ => {
                if let Some(done) = rule(name, args, out) {
                    return done.map_err(wrong);
                }
                let s = self.world.as_mut().ok_or("No world is open")?;
                match name {
                    // The answer to an action is what it changed.
                    "act" => {
                        apply(s, serde_json::from_str::<Action>(args).map_err(wrong)?)?;
                        self.known.changes(s, out);
                    }
                    "changes" => self.known.changes(s, out),
                    "save" => write_json(out, s),
                    _ => match ask(s, name, args, out) {
                        Some(done) => done.map_err(wrong)?,
                        None => drill(s, name, args, out).ok_or_else(|| format!("Unknown request: {name}"))??,
                    },
                }
            }
        }
        Ok(())
    }
}

/// Makes room for a text of this many bytes and says where to write it.
#[unsafe(no_mangle)]
pub extern "C" fn room(len: usize) -> *mut u8 {
    BUFFER.with_borrow_mut(|b| {
        b.clear();
        b.resize(len, 0);
        b.as_mut_ptr()
    })
}
/// Keeps the words of a panic, so that the page can say what went wrong before it starts the engine again.
fn listen_for_faults() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        std::panic::set_hook(Box::new(|info| {
            BUFFER.with(|b| {
                if let Ok(mut b) = b.try_borrow_mut() {
                    *b = info.to_string().into_bytes()
                }
            })
        }))
    });
}
/// After the engine stopped: the length of what it said (read it at `result`).
#[unsafe(no_mangle)]
pub extern "C" fn fault() -> usize {
    BUFFER.with(|b| b.try_borrow().map_or(0, |b| b.len()))
}
/// Handles the request in the buffer (the name is its first `name` bytes). The answer is then in the buffer: this
/// returns its length, or minus that and one more for an error.
#[unsafe(no_mangle)]
pub extern "C" fn request(name: usize) -> isize {
    listen_for_faults();
    let text = String::from_utf8(BUFFER.take()).unwrap_or_default();
    let (name, args) = text.split_at(name);
    let mut out = Vec::new();
    let done = BRIDGE.with_borrow_mut(|b| b.answer(name, args, &mut out));
    let failed = done.is_err();
    if let Err(why) = done {
        out = why.into_bytes();
    }
    let len = out.len() as isize;
    BUFFER.set(out);
    if failed { -len - 1 } else { len }
}
/// Where the answer is.
#[unsafe(no_mangle)]
pub extern "C" fn result() -> *const u8 {
    BUFFER.with_borrow(|b| b.as_ptr())
}
