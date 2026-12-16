use crate::physics::{Bridge, DEFAULT_MAX_TICKS, Star, World};

/// Builds the hardcoded Milestone 1 constellation:
/// - 20 stars at irregular heights across the 1280x720 sky
/// - 7 real bridges forming a complete route (plus an upper branch) from start (0) to exit (19)
/// - 7 convincing fake bridges branching off along the sky that shatter on contact
pub fn hardcoded_world() -> World {
    let stars = [
        Star::new(95, 250),   // 0: START
        Star::new(285, 250),  // 1: upper-left flat partner
        Star::new(255, 445),  // 2: mid-left lower
        Star::new(120, 585),  // 3: bottom-left
        Star::new(455, 145),  // 4: high-left
        Star::new(470, 325),  // 5: mid-left-center
        Star::new(430, 555),  // 6: lower-left-center
        Star::new(645, 195),  // 7: upper-center
        Star::new(665, 415),  // 8: center
        Star::new(615, 605),  // 9: bottom-center
        Star::new(825, 135),  // 10: high-right-center
        Star::new(845, 335),  // 11: mid-right-center
        Star::new(855, 530),  // 12: lower-right-center
        Star::new(740, 620),  // 13: deep bottom-right-center
        Star::new(1010, 210), // 14: upper-right
        Star::new(1025, 415), // 15: mid-right approach
        Star::new(1045, 585), // 16: bottom-right
        Star::new(290, 125),  // 17: top-left
        Star::new(1160, 150), // 18: top-right
        Star::new(1185, 365), // 19: EXIT
    ];

    let bridges = [
        // Real constellation (7 edges: 0-1-5-8-11-15-19 plus upper real branch 11-14)
        Bridge::new(0, 1, true),   // 0: flat start truss
        Bridge::new(1, 5, true),   // 1: gentle downhill
        Bridge::new(5, 8, true),   // 2: gentle downhill
        Bridge::new(8, 11, true),  // 3: uphill climb
        Bridge::new(11, 15, true), // 4: gentle downhill
        Bridge::new(15, 19, true), // 5: uphill approach to exit
        Bridge::new(11, 14, true), // 6: steep uphill optional branch
        // Fake bridges (look identical until stepped on!)
        Bridge::new(0, 2, false),   // 7: steep downhill decoy from start
        Bridge::new(1, 4, false),   // 8: tempting uphill shortcut from star 1
        Bridge::new(4, 7, false),   // 9: upper sky decoy
        Bridge::new(5, 7, false),   // 10: uphill decoy from star 5
        Bridge::new(8, 12, false),  // 11: lower decoy from center star 8
        Bridge::new(12, 16, false), // 12: lower-right decoy
        Bridge::new(14, 19, false), // 13: devious decoy straight to exit from upper branch
    ];

    World::new(&stars, &bridges, 0, 19, DEFAULT_MAX_TICKS)
}
