use crate::map::StarMap;

/// Most bridges one player can draw in a round.
pub const MAX_DRAWN: usize = 8;

/// A player's sealed drawing: 1 to 8 bridges in canonical order.
///
/// Canonical means each edge is `(left, right)`, sorted and unique, so one drawing has exactly
/// one byte encoding and therefore exactly one commitment hash per salt.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Drawing {
    edges: [(u8, u8); MAX_DRAWN],
    count: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DrawingError {
    Empty,
    TooMany,
    IllegalBridge,
    NotCanonical,
}

impl Drawing {
    /// Builds a drawing from edges in any order or direction, dropping duplicates.
    pub fn from_edges(map: &StarMap, edges: &[(u8, u8)]) -> Result<Self, DrawingError> {
        let mut drawing = Self::default();
        for &(a, b) in edges {
            let edge = (a.min(b), a.max(b));
            if !map.is_legal_edge(a, b) {
                return Err(DrawingError::IllegalBridge);
            }
            if drawing.edges().contains(&edge) {
                continue;
            }
            if drawing.count as usize == MAX_DRAWN {
                return Err(DrawingError::TooMany);
            }
            drawing.edges[drawing.count as usize] = edge;
            drawing.count += 1;
        }
        if drawing.count == 0 {
            return Err(DrawingError::Empty);
        }
        drawing.edges[..drawing.count as usize].sort_unstable();
        Ok(drawing)
    }

    /// Parses the two-bytes-per-bridge encoding used on-chain and on the wire.
    pub fn from_bytes(map: &StarMap, bytes: &[u8]) -> Result<Self, DrawingError> {
        if bytes.is_empty() {
            return Err(DrawingError::Empty);
        }
        if !bytes.len().is_multiple_of(2) {
            return Err(DrawingError::NotCanonical);
        }
        if bytes.len() > 2 * MAX_DRAWN {
            return Err(DrawingError::TooMany);
        }
        let mut drawing = Self::default();
        for pair in bytes.as_chunks::<2>().0 {
            let edge = (pair[0], pair[1]);
            if edge.0 >= edge.1 || drawing.edges().last().is_some_and(|last| *last >= edge) {
                return Err(DrawingError::NotCanonical);
            }
            if !map.is_legal_edge(edge.0, edge.1) {
                return Err(DrawingError::IllegalBridge);
            }
            drawing.edges[drawing.count as usize] = edge;
            drawing.count += 1;
        }
        Ok(drawing)
    }

    /// Writes the canonical encoding into `out` and returns how many bytes were used.
    pub fn write_bytes(&self, out: &mut [u8; 2 * MAX_DRAWN]) -> usize {
        for (i, &(a, b)) in self.edges().iter().enumerate() {
            out[2 * i] = a;
            out[2 * i + 1] = b;
        }
        2 * self.count as usize
    }

    pub fn edges(&self) -> &[(u8, u8)] {
        &self.edges[..self.count as usize]
    }

    pub fn contains(&self, edge: (u8, u8)) -> bool {
        self.edges().contains(&edge)
    }

    /// "Photographic Memory": exactly the real constellation, nothing more or less.
    pub fn is_exact_copy(&self, map: &StarMap) -> bool {
        self.edges() == map.real()
    }
}
