use pdf_toolkit_core::merge_request::{natural_sort, MergeQueue, MergeRequest};
#[test]
fn requests_remain_separate_and_redelivery_is_ignored() {
    let a = MergeRequest {
        id: uuid::Uuid::new_v4().to_string(),
        paths: vec!["C:/a.pdf".into(), "C:/b.pdf".into()],
    };
    let mut queue = MergeQueue::default();
    assert!(queue.enqueue(a.clone()).unwrap());
    assert!(!queue.enqueue(a.clone()).unwrap());
    let b = MergeRequest {
        id: uuid::Uuid::new_v4().to_string(),
        ..a.clone()
    };
    assert!(queue.enqueue(b).unwrap());
    assert_eq!(queue.pending().len(), 2);
    queue.complete(&a.id).unwrap();
    assert!(!queue.enqueue(a).unwrap());
    assert_eq!(queue.pending().len(), 1);
}
#[test]
fn invalid_request_ids_and_paths_are_rejected() {
    let mut r = MergeRequest {
        id: uuid::Uuid::new_v4().to_string(),
        paths: vec!["C:/日本語 file 1.pdf".into(), "C:/file 2.PDF".into()],
    };
    assert!(r.validate().is_ok());
    r.paths[1] = "--execute.exe".into();
    assert!(r.validate().is_err());
    r.paths[1] = "C:/a.txt".into();
    assert!(r.validate().is_err());
    r.paths[1] = r.paths[0].clone();
    assert!(r.validate().is_err());
    r.paths.pop();
    assert!(r.validate().is_err());
    r.id = "../../outside".into();
    assert!(r.validate().is_err());
}
#[test]
fn natural_sort_handles_large_numbers_without_overflow() {
    let mut paths = vec![
        "C:/page10.pdf".into(),
        "C:/page2.pdf".into(),
        "C:/page100000000000000000000.pdf".into(),
        "C:/page1.pdf".into(),
    ];
    natural_sort(&mut paths);
    assert_eq!(paths[0], "C:/page1.pdf");
    assert_eq!(paths[1], "C:/page2.pdf");
    assert_eq!(paths[2], "C:/page10.pdf");
}
