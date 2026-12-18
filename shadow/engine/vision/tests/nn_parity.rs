//! The Rust forward pass against PyTorch probabilities exported together with the weights.

use umbra_vision::nn::Net;
use umbra_vision::CROP;

/// "UMBP", crop count, then per crop CROP*CROP bytes (255 = shadow) and the PyTorch probability.
const FIXTURE: &[u8] = include_bytes!("fixtures/nn_parity.bin");

#[test]
fn rust_matches_pytorch_on_held_out_crops() {
    assert_eq!(&FIXTURE[..4], b"UMBP");
    let n = u32::from_le_bytes([FIXTURE[4], FIXTURE[5], FIXTURE[6], FIXTURE[7]]) as usize;
    let record = CROP * CROP + 4;
    assert!(n >= 500, "only {n} crops in the fixture");
    assert_eq!(FIXTURE.len(), 8 + n * record);
    let net = Net::embedded();
    assert!(net.is_trained());
    let mut crop = vec![0f32; CROP * CROP];
    let (mut worst, mut hands, mut others) = (0f32, 0, 0);
    for k in 0..n {
        let rec = &FIXTURE[8 + k * record..8 + (k + 1) * record];
        for (o, &b) in crop.iter_mut().zip(rec) {
            *o = b as f32 / 255.0;
        }
        let t = &rec[CROP * CROP..];
        let want = f32::from_le_bytes([t[0], t[1], t[2], t[3]]);
        let got = net.hand_prob(&crop);
        worst = worst.max((got - want).abs());
        hands += (want >= 0.5) as u32;
        others += (want < 0.5) as u32;
    }
    println!("parity over {n} crops ({hands} scored as hands, {others} as not): max abs difference {worst:e}");
    assert!(hands >= 50 && others >= 50, "the fixture must cover both outcomes");
    assert!(worst < 1e-4, "max abs difference {worst}");
}
